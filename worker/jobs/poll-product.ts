// poll-product worker — eklentinin okuduğu Amazon fiyat + stok verisiyle eBay fiyat/stok güncelle.
// Hem normal tarama hem AUTO-RECOVERY (duraklatılmış ürünü tekrar açma) bu worker'da.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { calculateEbayPriceForMarket, isPriceSpike, determineQty, isSignificantChange } from "@/lib/repricer";
import { revalidateListingTitle } from "@/lib/ebay/revalidate";
import { isListingEligibleForPoll, isStoreOperational, OPERATIONAL_STORE_WHERE } from "@/lib/ebay/listing-eligibility";
import { AD_FEE_SELECT, resolveExtraCosts, withAdFee } from "@/lib/cross-market";
import { resolveMarginRate } from "@/lib/margin-tiers";
import { updateListingQueue, publishListingQueue, type PollProductJobData } from "@/lib/queues";
import { recordListingEventsSafe } from "@/lib/listing-events";
import { eventsForPause, eventsForActive, type ActiveListingUpdate, type PollListing } from "@/lib/listing-events-core";

// ─── Aktif listing'leri duraklat + eBay'e qty 0 GÖNDER (oversell koruması) ──────
// Sadece DB'yi değil eBay'i de güncellemek şart; yoksa eBay'de satılabilir kalır.
// SIRA KRİTİK: ÖNCE eBay qty-0 işini (Redis'te kalıcı) kuyruğa at, SONRA DB'yi
// paused yap. Enqueue ile DB-update arasında çökersek DB "active" kalır →
// sonraki tarama idempotent şekilde tekrar pause eder (zararsız tekrar).
// Ters sırada (önce DB) çökersek DB "paused" der ama eBay'de ürün satılabilir
// kalır VE re-run status:active filtresine takılmaz = KALICI OVERSELL.
// jobId stable (Date.now() YOK) → tekrar enqueue idempotent, çift qty-0 olmaz.
// Kapalı (isActive=false) / bağlantısı kopuk mağazanın ilanlarına DOKUNULMAZ (iş kuralı):
// onlar "active" kalır; mağaza açılınca sonraki taramada normal akışla duraklatılır.

async function pauseAllListings(productId: string): Promise<void> {
  const listings = await prisma.listing.findMany({
    where: { productId, status: "active", ebayAccount: OPERATIONAL_STORE_WHERE },
    select: { id: true, currentPrice: true, ebayListingId: true },
  });
  // 1) ÖNCE eBay'de yayında olanları qty 0'a çek (Redis'te kalıcı iş)
  await Promise.all(
    listings
      .filter((l) => l.ebayListingId)
      .map((l) =>
        updateListingQueue.add(
          "update-listing",
          { listingId: l.id, price: l.currentPrice ?? 0, qty: 0 },
          // Bitmiş/düşmüş iş kuyrukta kalırsa aynı jobId tekrar eklenemez → stok sıfırlanmaz (oversell)
          { jobId: `pause-listing-${l.id}`, removeOnComplete: true, removeOnFail: true }
        )
      )
  );
  // 2) SONRA DB'yi paused yap
  await prisma.listing.updateMany({
    where: { productId, status: "active", ebayAccount: OPERATIONAL_STORE_WHERE },
    data: { status: "paused", currentQty: 0 },
  });
}

// ─── Job işleyici ─────────────────────────────────────────────────────────────
async function processPollProduct(job: Job<PollProductJobData>): Promise<void> {
  const { productId, recovery = false } = job.data;

  // 1. Ürünü + TÜM listing'leri (aktif + duraklatılmış) çek
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: {
      listings: {
        select: {
          id: true,
          userId: true,
          ebaySite: true,
          marginPct: true,
          ebayAccountId: true,
          ebayListingId: true,
          status: true,
          currentPrice: true,
          currentQty: true,
          lastEbayError: true,
          ebayAccount: { select: { isActive: true, needsReauth: true, ...AD_FEE_SELECT } },
          user: {
            select: {
              uploadProfitMarginPct: true,
              uploadMarginTiers: true,
              uploadMinProfitAmount: true,
              ebayIntlFeePct: true,
              ebayFxFeePct: true,
              crossExtraPct: true,
              crossExtraFixed: true,
            },
          },
        },
      },
    },
  });

  if (!product) throw new Error(`Product bulunamadı: ${productId}`);
  if (!product.asin) {
    job.log(`ASIN yok — atlanıyor: ${productId}`);
    return;
  }
  // Duraklatılmış ürün: yalnız recovery modunda işlenir; manuel duraklatma asla oto-açılmaz
  if (product.status === "paused" && !recovery) {
    job.log(`Ürün duraklatılmış (recovery değil) — atlanıyor: ${productId}`);
    return;
  }
  if (product.status === "paused" && product.pauseReason === "manual") {
    job.log(`Manuel duraklatma — oto-recovery yapılmaz: ${productId}`);
    return;
  }

  const now = new Date();

  // 2. Amazon verisi: yalnız VDS stok eklentisinden gelir (scanner/stock.ts → prefetched).
  //    Veri yoksa bekle: sayaçlara / lastScrapedAt'a DOKUNMA (bayat-veri koruması gerçek süreyi görsün).
  const scraped = job.data.prefetched;
  if (!scraped) {
    job.log(`eklenti bekleniyor — hazır veri yok: ${product.asin}`);
    return;
  }

  const newAmazonPrice = scraped.price; // null olabilir (out/unknown)
  const { stockStatus, stockQty } = scraped;

  // 3. Stok → adet + duraklatma sebebi
  let newQty = determineQty(stockStatus, stockQty);
  let newPollTier = product.pollTier;
  if (stockStatus === "low" && newQty === 1) newPollTier = "hot";

  let pauseReason: string | null = null;
  if (newQty === 0) {
    pauseReason = stockStatus === "low" ? "low_stock" : "out_of_stock";
  }

  // 4. Fiyat tabanlı kontroller (fiyat okunabildiyse)
  const ebaySite = product.listings[0]?.ebaySite ?? "EBAY_US";
  let newEbayPrice = product.calculatedEbayPrice;

  if (newAmazonPrice !== null && pauseReason === null) {
    const oldAmazonPrice = product.amazonPrice ?? newAmazonPrice;
    if (isPriceSpike(oldAmazonPrice, newAmazonPrice)) {
      // Aşırı zıplama freni — duraklat (sonraki tarama doğrularsa recovery geri açar)
      pauseReason = "price_spike";
      newQty = 0;
    } else {
      const calc = await calculateEbayPriceForMarket(
        newAmazonPrice,
        product.amazonMarket ?? "US",
        ebaySite,
        product.ebayFeeRate,
        product.targetMargin,
        withAdFee(resolveExtraCosts(product.listings[0]?.user, product.amazonMarket, ebaySite), product.listings[0]?.ebayAccount),
        product.listings[0]?.user?.uploadMinProfitAmount ?? 0
      );
      newEbayPrice = calc.ebayPrice;
      if (product.floorPrice !== null && newEbayPrice < product.floorPrice) {
        pauseReason = "floor";
        newQty = 0;
      }
    }
  }

  const shouldPause = newQty === 0 || pauseReason !== null;

  // 5. OVERSELL FRENİ — sıralama kritik: duraklatılacaksa ÖNCE eBay'i güvene al,
  //    SONRA DB'yi paused yap. pauseAllListings qty 0 işini BullMQ'ya (Redis'te
  //    kalıcı) koyar → süreç burada çökse bile eBay sonunda qty 0'a iner.
  //    Ters sırada (önce DB paused) çökersek DB "duraklatıldı" der ama eBay'de
  //    ürün satılabilir kalır = OVERSELL. Bu sırada (pauseAllListings sonrası,
  //    product.update öncesi) çökersek ürün "active" kalır ve sonraki tarama
  //    tekrar duraklatır (pauseAllListings idempotent, zararsız tekrar).
  // Olay günlüğü (Stok & Fiyat sayfası): pauseAllListings listeleri değiştirmeden ÖNCE okunan
  // anlık görüntüden üretilir; yazım hatası taramayı bozmaz (recordListingEventsSafe yutar).
  // Kapalı/kopuk mağazanın ilanları işlenmez → olay da yazılmaz.
  const eventListings: PollListing[] = product.listings
    .filter((l) => isStoreOperational(l.ebayAccount))
    .map((l) => ({
    id: l.id,
    userId: l.userId,
    ebayAccountId: l.ebayAccountId,
    status: l.status,
    currentPrice: l.currentPrice,
    currentQty: l.currentQty,
    ebayListingId: l.ebayListingId,
  }));

  if (shouldPause) {
    await pauseAllListings(productId);
    await recordListingEventsSafe(eventsForPause(productId, eventListings, pauseReason));
  }

  // 6. Ürünü güncelle (başarılı tarama → fail sayacı sıfırlanır)
  await prisma.product.update({
    where: { id: productId },
    data: {
      amazonPrice: newAmazonPrice ?? product.amazonPrice,
      amazonStockStatus: stockStatus,
      amazonStockQty: stockQty,
      calculatedEbayPrice: newEbayPrice,
      pollTier: newPollTier,
      lastScrapedAt: now,
      lastScrapeSource: "extension",
      scrapeFailCount: 0,
      lastScrapeError: null,
      status: shouldPause ? "paused" : "active",
      pauseReason: shouldPause ? pauseReason : null,
      ...(scraped.title ? { title: scraped.title } : {}),
      // Prime bilgisi yalnız eklentiden gelir; gelmediyse mevcut değere dokunma
      ...(typeof scraped.isPrime === "boolean" ? { isPrime: scraped.isPrime } : {}),
    },
  });

  // Prime Deposu bayrağı: aynı ASIN depoda varsa YALNIZ true yazılır. Stok taramasındaki Prime=false
  // güvenilmez (oturumsuz Chrome rozet göstermez) → false yazılmaz, mevcut değer korunur.
  // Depo satırı yoksa updateMany 0 satır etkiler; bayrak yazımı stok/fiyat akışını asla düşürmez.
  if (scraped.isPrime === true) {
    await prisma.depotProduct
      // Depo ülke bazlıdır: yalnız ürünün KENDİ pazarındaki satır güncellenir.
      .updateMany({ where: { asin: product.asin, amazonMarket: product.amazonMarket }, data: { isPrime: true } })
      .catch((e) => console.warn("[poll-product] depo isPrime yazılamadı:", e instanceof Error ? e.message : e));
  }

  // Stok/fiyat geçmişi (flapping tespiti + trend + debug)
  await prisma.stockSnapshot
    .create({
      data: {
        productId,
        amazonPrice: newAmazonPrice,
        stockStatus,
        stockQty,
        ebayPrice: newEbayPrice,
        source: recovery ? "recovery" : "poll",
      },
    })
    .catch(() => {});

  if (shouldPause) {
    job.log(`Duraklatıldı (${pauseReason}) stok=${stockStatus}(${stockQty ?? "∞"}): ${product.asin}`);
    return;
  }

  // 6. Uygun listing'leri güncelle/yayınla/REAKTİVE et.
  //    Uygun = mağaza açık (isActive + bağlantı kopuk değil) VE (aktif VEYA stok kaynaklı
  //    duraklatılmış: eBay hatası yok). Kapalı mağazanın ilanlarına dokunulmaz.
  const eligible = product.listings.filter((l) => isListingEligibleForPoll(l));

  if (eligible.length === 0) {
    job.log(`Uygun listing yok: ${productId}`);
    return;
  }

  let publishCount = 0;
  let updateCount = 0;
  let reactivateCount = 0;
  let skipCount = 0;
  let blockedCount = 0;
  const priceUpdates: ActiveListingUpdate[] = [];

  await Promise.all(
    eligible.map(async (listing) => {
      const margin = resolveMarginRate({ listingMarginPct: listing.marginPct, settings: listing.user, amazonCost: newAmazonPrice ?? product.amazonPrice, fallbackRate: product.targetMargin });

      const { ebayPrice } = await calculateEbayPriceForMarket(
        newAmazonPrice ?? product.amazonPrice ?? 0,
        product.amazonMarket ?? "US",
        listing.ebaySite ?? "EBAY_US",
        product.ebayFeeRate,
        margin,
        withAdFee(resolveExtraCosts(listing.user, product.amazonMarket, listing.ebaySite), listing.ebayAccount),
        listing.user?.uploadMinProfitAmount ?? 0
      );

      // Fiyat/stok + status'u DB'ye her zaman yaz (kayıt taze kalsın).
      // Tarama sürerken kapatılan ("ended") ilan geri açılmaz, eBay işi de kuyruğa girmez.
      const { count } = await prisma.listing.updateMany({
        where: { id: listing.id, status: { not: "ended" } },
        data: { currentPrice: ebayPrice, currentQty: newQty, status: "active" },
      });
      if (count === 0) return undefined;

      const wasPaused = listing.status === "paused";
      if (wasPaused) reactivateCount++;
      priceUpdates.push({
        listing: eventListings.find((e) => e.id === listing.id) as PollListing,
        newPrice: ebayPrice,
        priceSignificant: isSignificantChange(listing.currentPrice, ebayPrice),
      });

      if (!listing.ebayListingId) {
        // YENİDEN DOĞRULAMA (ilk yayın kapısı) — depo başlığı (product.title, in-memory
        // baseline) ile o an canlı çekilen başlık (scraped.title) tutarlı mı? ASIN farklı
        // ürüne dönüştürülmüşse müşterinin mağazasına YANLIŞ ürün düşmesin → yayını engelle.
        const reval = revalidateListingTitle(product.title, scraped.title);
        if (!reval.ok) {
          blockedCount++;
          await prisma.listing.update({
            where: { id: listing.id },
            data: { status: "paused", currentQty: 0, lastEbayError: `revalidate: ${reval.reason}` },
          });
          job.log(`Yayın ENGELLENDI (revalidate): ${reval.reason} | listing ${listing.id} | ${product.asin}`);
          return undefined;
        }
        publishCount++;
        return publishListingQueue.add(
          "publish-listing",
          { listingId: listing.id, ebayAccountId: listing.ebayAccountId },
          { jobId: `publish-listing-${listing.id}-${Date.now()}` }
        );
      }

      // HİSTEREZİS: reaktivasyon/stok değişimi yoksa ve fiyat farkı önemsizse
      // eBay'e dokunma (gereksiz API trafiği + fiyat flapping önlenir).
      const priceChanged = isSignificantChange(listing.currentPrice, ebayPrice);
      const qtyChanged = listing.currentQty !== newQty;
      if (!wasPaused && !priceChanged && !qtyChanged) {
        skipCount++;
        return undefined;
      }

      updateCount++;
      return updateListingQueue.add(
        "update-listing",
        { listingId: listing.id, price: ebayPrice, qty: newQty },
        { jobId: `update-listing-${listing.id}-${Date.now()}` }
      );
    })
  );

  // Tek createMany: fiyat değişimleri + stok geldi (yalnız değişimde olay üretilir)
  await recordListingEventsSafe(eventsForActive(productId, priceUpdates, product.pauseReason, newQty));

  job.log(
    `Tamamlandı${recovery ? " (RECOVERY)" : ""}: ${product.asin} | eBay: $${newEbayPrice?.toFixed(2) ?? "?"} | stok: ${stockStatus}(${stockQty ?? "∞"}) | yayınla=${publishCount} güncelle=${updateCount} reaktive=${reactivateCount} atlanan(histerezis)=${skipCount} engellenen(revalidate)=${blockedCount}`
  );
}

// ─── Worker factory ────────────────────────────────────────────────────────────
export function createPollProductWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<PollProductJobData>("poll-product", processPollProduct, {
    connection,
    concurrency: 4,
  });

  worker.on("completed", (job) => {
    console.log(`[poll-product] ✓ ${job.id} | productId: ${job.data.productId}`);
  });
  worker.on("failed", (job, err) => {
    console.error(`[poll-product] ✗ ${job?.id} | productId: ${job?.data.productId} | ${err.message}`);
  });
  worker.on("error", (err) => {
    console.error(`[poll-product] Worker hatası:`, err);
  });

  return worker;
}
