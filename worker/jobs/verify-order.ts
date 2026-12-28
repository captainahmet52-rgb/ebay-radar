// verify-order worker — Sipariş-anı doğrulama (EN KRİTİK KORUMA)
// eBay sipariş webhook'u geldiğinde, sipariş işlenmeden önce
// Amazon fiyat + stok canlı kontrol edilir (VDS ürün-verisi eklentisinin sipariş ANINDAN SONRA
// okuduğu sayfa; yoksa sıraya "order" önceliğiyle alınır ve beklenir — fail-closed).
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import {
  AmazonDataPendingError,
  AmazonDataUnreadableError,
  planLiveWait,
  readLiveAmazonProduct,
  requestFreshAmazonReading,
} from "@/lib/scanner/live-product";
import { convertSourceToEbayCurrency, computeSaleProfit } from "@/lib/repricer";
import { recomputeOrderProfit } from "@/lib/orders/real-profit";
import { resolveExtraCosts } from "@/lib/cross-market";
import { cancelOrder } from "@/lib/ebay/fulfillment";
import { fulfillEbayOrder } from "@/lib/ebay/fulfill-order";
import { notifyOrderWaitingForExtension } from "@/lib/admin-notify";
import { updateListingQueue, verifyOrderQueue, type VerifyOrderJobData } from "@/lib/queues";

// Eklenti cevap verene kadar dakikada bir tekrar: en fazla 6 saat; 30. dakikada yöneticiye haber.
const WAIT_DELAY_MS = 60_000;
const WAIT_POLICY = { maxWaits: 360, notifyAt: 30 };
/** Okunamayan sayfa için en fazla bu kadar yeni okuma istenir (sonra yalnız beklenir). */
const MAX_FORCED_REFRESHES = 3;

/**
 * Eklenti verisi yok/güvenilmez: sipariş "pending" kalır (ne onay ne iptal), iş gecikmeli yeniden eklenir.
 * jobId her adımda benzersiz → webhook'un `verify-order-<id>` işiyle çakışmaz, çift zincir oluşmaz.
 */
async function waitForExtension(
  job: Job<VerifyOrderJobData>,
  order: { id: string; userId: string },
  product: { asin: string; market: string },
  err: AmazonDataPendingError | AmazonDataUnreadableError
): Promise<void> {
  const plan = planLiveWait(job.data.waits ?? 0, WAIT_POLICY);
  if (plan.notify) await notifyOrderWaitingForExtension(order.id, order.userId, "waiting").catch(() => {});
  if (plan.giveUp) {
    await notifyOrderWaitingForExtension(order.id, order.userId, "gave_up").catch(() => {});
    // 'pending' kalır (onay/iptal yok → bot almaz) ama Kaptan görsün: yalnız kimsenin almadığı sipariş "elle ver"e düşer
    await prisma.order.updateMany({
      where: { id: order.id, managedStatus: "awaiting_admin", amazonOrderId: null, OR: [{ autoOrderStatus: null }, { autoOrderStatus: "no_balance" }] },
      data: { autoOrderStatus: "failed", autoOrderError: "Amazon sayfası 6 saat okunamadı — kontrol edip elle ver" },
    });
    job.log(`6 saattir eklenti cevap vermedi — sipariş 'pending' bırakıldı: ${order.id}`);
    return;
  }
  let refreshes = job.data.refreshes ?? 0;
  if (err instanceof AmazonDataUnreadableError && refreshes < MAX_FORCED_REFRESHES) {
    await requestFreshAmazonReading(product.asin, product.market, "order");
    refreshes++;
  }
  await verifyOrderQueue.add(
    "verify-order",
    { orderId: order.id, waits: plan.waits, refreshes },
    { delay: WAIT_DELAY_MS, jobId: `verify-order-${order.id}-w${plan.waits}` }
  );
  job.log(`Amazon verisi bekleniyor (${err.message}) — 60 sn sonra tekrar (${plan.waits}. bekleme)`);
}

// ─── Job işleyici ─────────────────────────────────────────────────────────────
async function processVerifyOrder(
  job: Job<VerifyOrderJobData>
): Promise<void> {
  const { orderId } = job.data;

  // 1. Order + Listing + Product çek
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      listing: {
        include: {
          product: true,
          user: {
            select: {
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

  if (!order) {
    throw new Error(`Order bulunamadı: ${orderId}`);
  }

  if (order.fulfillmentStatus !== "pending") {
    job.log(
      `Order zaten işlenmiş (${order.fulfillmentStatus}) — atlanıyor: ${orderId}`
    );
    return;
  }

  const { listing } = order;
  const { product } = listing;

  if (!product) {
    throw new Error(`Listing'e bağlı product bulunamadı: ${listing.id}`);
  }

  if (!product.asin) {
    throw new Error(`Product'ta ASIN yok: ${product.id}`);
  }

  const soldPrice = order.soldPrice;
  if (soldPrice === null) {
    throw new Error(`Order'da soldPrice yok: ${orderId}`);
  }

  job.log(
    `Sipariş doğrulanıyor: ${orderId} | ASIN: ${product.asin} | Satış fiyatı: $${soldPrice}`
  );

  // 2. CANLI Amazon verisi: eklentinin sipariş anından SONRA okuduğu sayfa.
  //    Yoksa/güvenilmezse sipariş "pending" kalır ve beklenir (fail-closed: asla körlemesine onaylama).
  const market = product.amazonMarket ?? "US";
  let scraped;
  try {
    scraped = await readLiveAmazonProduct(product.asin, market, { since: order.createdAt, source: "order" });
  } catch (err) {
    if (err instanceof AmazonDataPendingError || err instanceof AmazonDataUnreadableError) {
      return waitForExtension(job, order, { asin: product.asin, market }, err);
    }
    throw err;
  }

  const liveAmazonPrice = scraped.price;
  const { stockStatus, stockQty } = scraped;

  job.log(
    `Canlı Amazon verisi: fiyat=$${liveAmazonPrice ?? "N/A"}, stok=${stockStatus}(${stockQty ?? "∞"})`
  );

  // Stok geçmişine kaydet (sipariş-anı canlı kontrol)
  await prisma.stockSnapshot
    .create({
      data: {
        productId: product.id,
        amazonPrice: liveAmazonPrice,
        stockStatus,
        stockQty,
        source: "verify",
      },
    })
    .catch(() => {});

  // Makine-okunur iptal sebebi kodu (analitik + pauseReason + eBay enum eşlemesi için).
  // null → iptal yok. "out_of_stock" | "low_stock" | "price_spike".
  let cancelCode: "out_of_stock" | "low_stock" | "price_spike" | null = null;
  // İnsan-okunur açıklama (loglar için).
  let cancelDetail: string | null = null;

  // 3a. Stok kontrolü: "out" veya kritik az stok (1–2 adet) → iptal
  if (stockStatus === "out") {
    cancelCode = "out_of_stock";
    cancelDetail = "Amazon stoku tükendi";
  } else if (stockStatus === "low") {
    const qty = stockQty ?? 1;
    if (qty < 3) {
      cancelCode = "low_stock";
      cancelDetail = `Amazon stok kritik seviyede düşük: ${qty} adet`;
    }
  }

  // Uluslararası/çapraz maliyetler + kaynak maliyetin eBay para birimine çevrimi.
  // soldPrice eBay pazar para birimindedir; liveAmazonPrice KAYNAK para birimindedir
  // (ör. UK ürünü £). Karşılaştırma/kâr hesabı öncesi çevirmek ŞART — yoksa çapraz
  // pazarda para birimleri karışır ve hem iptal eşiği hem netProfit yanlış olur.
  const extras = resolveExtraCosts(
    listing.user,
    product.amazonMarket,
    listing.ebaySite
  );
  const liveCostInEbayCurrency =
    liveAmazonPrice !== null
      ? await convertSourceToEbayCurrency(
          liveAmazonPrice + extras.extraSourceFixed,
          product.amazonMarket ?? "US",
          listing.ebaySite ?? "EBAY_US"
        )
      : null;

  // 3b. Fiyat kontrolü: Canlı maliyet (eBay parasına çevrilmiş) satış fiyatının
  // %20'sinden fazla üstündeyse → iptal (marj erimiş, zarar garantili)
  if (cancelCode === null && liveCostInEbayCurrency !== null) {
    const priceThreshold = soldPrice * 1.2; // soldPrice'ın %20 üstü
    if (liveCostInEbayCurrency > priceThreshold) {
      cancelCode = "price_spike";
      cancelDetail = `Amazon maliyeti çok yükseldi: ${liveCostInEbayCurrency.toFixed(2)} > eşik ${priceThreshold.toFixed(2)} (eBay para birimi)`;
    }
  }

  // 4. Sonucu kaydet
  const now = new Date();

  if (cancelCode) {
    // OVERSELL FRENİ — SIRA KRİTİK. cancelCode belirlendiği anda, order "cancelled"
    // yapılMADAN ÖNCE eBay listing'i qty 0'a çekecek işi (Redis'te kalıcı) kuyruğa at.
    // Neden önce: processVerifyOrder başında `fulfillmentStatus !== "pending"` guard'ı
    // var. Eğer önce order'ı "cancelled" yapıp sonra qty-0 enqueue çökerse, job retry
    // erken-return'e takılır → eBay'de ürün satılabilir kalır = OVERSELL. qty-0'ı önce
    // garanti edersek order hâlâ "pending"dir, retry buraya tekrar girer.
    // jobId stable (Date.now() YOK) → tekrar enqueue idempotent. Hata YUTULMAZ:
    // throw → job fail → retry; oversell sessizce kaybolmaz.
    if (listing.ebayListingId) {
      await updateListingQueue.add(
        "update-listing",
        { listingId: listing.id, price: listing.currentPrice ?? 0, qty: 0 },
        { jobId: `pause-listing-${listing.id}`, removeOnComplete: true, removeOnFail: true }
      );
    }

    // Önce eBay'de siparişi gerçekten iptal et. Başarısız olursa hata fırlar,
    // job retry yapar — DB'yi "cancelled" işaretleyip eBay'de canlı bırakmayız.
    // Token/secret loglanmaz; ebayOrderId yoksa eBay'de iptal edilecek bir şey yok.
    // eBay'in kabul ettiği enum sınırlı; satıcı-karşılayamıyor (stok/fiyat) → OUT_OF_STOCK.
    // Gerçek iç sebep (price_spike dahil) DB'ye cancelCode olarak ayrıca yazılır.
    if (order.ebayOrderId) {
      await cancelOrder(
        listing.ebayAccountId,
        order.ebayOrderId,
        "OUT_OF_STOCK"
      );
    } else {
      console.warn(
        `[verify-order] ebayOrderId yok — eBay iptali atlanıyor: ${orderId}`
      );
    }

    // Listing'i duraklat (DB) — eBay qty-0 işi yukarıda zaten enqueue edildi.
    await prisma.listing.update({
      where: { id: listing.id },
      data: { status: "paused", currentQty: 0 },
    });

    // Sipariş iptal (en son: artık eBay güvende + listing paused)
    await prisma.order.update({
      where: { id: orderId },
      data: {
        fulfillmentStatus: "cancelled",
        cancellationReason: cancelCode,
        verifiedAt: now,
      },
    });

    // Product durumunu güncelle (recovery'nin geri açabilmesi için pauseReason)
    await prisma.product.update({
      where: { id: product.id },
      data: {
        amazonPrice: liveAmazonPrice ?? product.amazonPrice,
        amazonStockStatus: stockStatus,
        amazonStockQty: stockQty,
        status: "paused",
        pauseReason: cancelCode,
        lastScrapedAt: now,
      },
    });

    job.log(
      `SIPARIŞ İPTAL: ${orderId} | Sebep: ${cancelCode} (${cancelDetail ?? "—"})`
    );

    console.warn(
      `[verify-order] ⚠ Sipariş eBay'de iptal edildi: ${orderId} | Sebep: ${cancelCode} (${cancelDetail ?? "—"}) | eBay order: ${order.ebayOrderId ?? "N/A"}`
    );
  } else {
    // Sipariş onaylandı
    await prisma.order.update({
      where: { id: orderId },
      data: {
        fulfillmentStatus: "verified",
        verifiedAt: now,
        amazonPriceAtSale: liveAmazonPrice,
        // Net kâr — TAM maliyet modeli: kaynak maliyet eBay parasına çevrilir;
        // FVF + düzenleme + ücret KDV'si + uluslararası işlem + kur çevrim +
        // çapraz tamponlar dahil (computeSaleProfit, cross-market.ts).
        ...(liveCostInEbayCurrency !== null
          ? {
              netProfit: computeSaleProfit(
                soldPrice,
                liveCostInEbayCurrency,
                product.ebayFeeRate,
                listing.ebaySite ?? "EBAY_US",
                extras.extraRate
              ).netProfit,
            }
          : {}),
      },
    });

    // Gerçek ücret / reklam / elle girilen tutar varsa kâr onlarla yeniden yazılır (taze okuma)
    await recomputeOrderProfit(orderId).catch((err) =>
      job.log(`Kâr yeniden hesaplanamadı: ${err instanceof Error ? err.message : String(err)}`)
    );

    // Product güncel verisini de kaydet
    await prisma.product.update({
      where: { id: product.id },
      data: {
        amazonPrice: liveAmazonPrice ?? product.amazonPrice,
        amazonStockStatus: stockStatus,
        amazonStockQty: stockQty,
        lastScrapedAt: now,
      },
    });

    job.log(
      `SIPARIŞ DOĞRULANDI: ${orderId} | Amazon: $${liveAmazonPrice?.toFixed(2)} | Satış: $${soldPrice.toFixed(2)}`
    );

    // 5. Oto-kargolama açıksa: takip no al + eBay'e yükle (cüzdandan $0.43)
    //    Kargolama hatası verify job'ını DÜŞÜRMEZ (kendi içinde iade/bildirim yapar).
    const owner = await prisma.user.findUnique({
      where: { id: order.userId },
      select: { ebayAutoFulfill: true },
    });
    if (owner?.ebayAutoFulfill) {
      try {
        const r = await fulfillEbayOrder(orderId);
        job.log(`OTO-KARGOLANDI: ${orderId} | ${r.carrierCode} ${r.trackingNumber}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        job.log(`Oto-kargolama yapılamadı (${orderId}): ${msg}`);
      }
    }
  }
}

// ─── Worker factory ────────────────────────────────────────────────────────────
export function createVerifyOrderWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<VerifyOrderJobData>(
    "verify-order",
    processVerifyOrder,
    {
      connection,
      concurrency: 4,
      // Sipariş doğrulama kuyruğunda öncelik yüksek — limiter ekle
      limiter: {
        max: 20,
        duration: 1000, // saniyede max 20 sipariş doğrulama
      },
    }
  );

  worker.on("completed", (job) => {
    console.log(
      `[verify-order] ✓ Job tamamlandı: ${job.id} | orderId: ${job.data.orderId}`
    );
  });

  worker.on("failed", (job, err) => {
    console.error(
      `[verify-order] ✗ Job başarısız: ${job?.id} | orderId: ${job?.data.orderId} | Hata: ${err.message}`
    );
  });

  worker.on("error", (err) => {
    console.error(`[verify-order] Worker hatası:`, err);
  });

  return worker;
}
