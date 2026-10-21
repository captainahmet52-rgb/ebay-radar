// cj-suppliers worker — 2 saatte bir, CJ Dropshipping tedarikçi katmanı:
//   1) Shopify'a yüklenmiş ama CJ karşılığı olmayan ürünler için CJ'ye sourcing
//      ("bu ürünü bul") talebi gönder (günlük limitli). Satıcının Ürünlerim'de
//      "CJ'de ara" ile istedikleri (status=queued) önce gider; o tıklama ayrıca
//      yalnız gönderim yapan anlık bir tur tetikler (_trigger: "sourcing").
//   2) Bekleyen talepleri sorgula; bulunanları ProductSupplier olarak kaydet.
//   3) Kayıtlı tedarikçilerin stok/fiyat/kargosunu tazele; satılabilirlik ya da
//      maliyet değiştiyse ürünün Shopify listelemelerini HEMEN yeniden senkronla
//      (depodaki son AliExpress verisiyle — AliExpress taraması patlasa bile CJ
//      stoğu bitince Shopify'da satış durur; ek ScrapingBee maliyeti de yok).
// CJ hız limiti saniyede 1 istek — client sıraya alır; tur bütçeleri buna göre küçük.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { isCjConfigured } from "@/lib/cj/client";
import {
  createCjSourcing,
  getCjFreightOptions,
  getCjInventoryByPid,
  getCjProductDetail,
  queryCjSourcingList,
} from "@/lib/cj/api";
import {
  findVariant,
  mapSourcingStatus,
  pickCheapestFreight,
  shipFromCandidates,
  stockStatusFromQty,
  variantStockByCountry,
} from "@/lib/cj/logic";
import type { AliStockStatus } from "@/lib/amazon-repricer";
import type { CjSuppliersJobData } from "@/lib/queues";
import { syncShopifyListings } from "./shopify-depot-sync";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** CJ sourcing ekibine günde en fazla bu kadar talep (hesap seviyesine göre CJ de sınırlar). */
const SOURCING_DAILY_LIMIT = Math.max(0, parseInt(process.env.CJ_SOURCING_DAILY_LIMIT ?? "20", 10) || 0);
const RESUBMIT_FAILED_SUBMIT_AFTER_MS = 3 * DAY_MS;
const SOURCING_GIVE_UP_AFTER_MS = 14 * DAY_MS;
const POLL_BATCH = 100;
// Tedarikçi başına 3-4 CJ çağrısı (detay + stok + 1-2 kargo) ≈ 4 sn → 120'lik tur ~8 dk.
// Kapasite: 2 saatte 120 → 12 saatte ~720 tedarikçi; daha fazlası olursa en eski
// kontrol edilenler önce gelir, 12 saatten eski veri zaten satılabilir sayılmaz.
const REFRESH_BATCH = Math.max(1, parseInt(process.env.CJ_REFRESH_BATCH ?? "120", 10) || 120);
/** Bir tedarikçi için denenecek en fazla depo (kargo çağrısı) sayısı. */
const MAX_WAREHOUSE_TRIES = 2;
const REFRESH_AFTER_MS = 6 * HOUR_MS;
const REFRESH_LOW_STOCK_AFTER_MS = 2 * HOUR_MS;
/** Maliyet bu oranda değişirse Shopify fiyatı yeniden değerlendirilir. */
const COST_CHANGE_RATIO = 0.05;

type Log = (msg: string) => void;

const ON_SHOPIFY = { shopifyListings: { some: { status: { not: "ended" } } } };

function errText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

// ── 1) Sourcing talebi gönder ────────────────────────────────────────────────
type SourcingCandidate = { id: string; aliId: string; title: string | null; imageUrl: string | null; aliCostUsd: number };
const CANDIDATE_SELECT = { id: true, aliId: true, title: true, imageUrl: true, aliCostUsd: true } as const;

/** Satıcının "CJ'de ara" ile istediği talepler — otomatik adaylardan ÖNCE gönderilir. */
async function queuedCandidates(take: number, log: Log): Promise<SourcingCandidate[]> {
  const queued = await prisma.supplierSourcingRequest.findMany({
    where: { provider: "cj", status: "queued" },
    select: { id: true, depotProduct: { select: CANDIDATE_SELECT } },
    orderBy: { updatedAt: "asc" },
    take,
  });
  const ready: SourcingCandidate[] = [];
  for (const q of queued) {
    if (q.depotProduct.imageUrl) {
      ready.push(q.depotProduct);
      continue;
    }
    // Görselsiz ürün CJ'ye gönderilemez — sırada sonsuza dek beklemesin
    await prisma.supplierSourcingRequest.update({
      where: { id: q.id },
      data: { status: "failed", failReason: "Ürün görseli yok" },
    });
    log(`Sourcing atlandı (görsel yok): ${q.depotProduct.aliId}`);
  }
  return ready;
}

async function submitSourcing(log: Log, onlyQueued = false): Promise<void> {
  const sentToday = await prisma.supplierSourcingRequest.count({
    where: { provider: "cj", submittedAt: { gte: new Date(Date.now() - DAY_MS) } },
  });
  const budget = SOURCING_DAILY_LIMIT - sentToday;
  if (budget <= 0) return;

  const queued = await queuedCandidates(budget, log);
  const retryCutoff = new Date(Date.now() - RESUBMIT_FAILED_SUBMIT_AFTER_MS);
  const auto =
    onlyQueued || budget - queued.length <= 0
      ? []
      : await prisma.amazonDepotProduct.findMany({
          where: {
            ...ON_SHOPIFY,
            imageUrl: { not: null },
            OR: [
              { sourcingRequests: { none: { provider: "cj" } } },
              { sourcingRequests: { some: { provider: "cj", status: "submit_failed", submittedAt: { lt: retryCutoff } } } },
            ],
          },
          select: CANDIDATE_SELECT,
          // En çok mağazada satılan ürün önce
          orderBy: { shopifyListings: { _count: "desc" } },
          take: budget - queued.length,
        });
  const candidates = [...queued, ...auto];

  let sent = 0;
  for (const p of candidates) {
    const where = { depotProductId_provider: { depotProductId: p.id, provider: "cj" } };
    try {
      const sourcingId = await createCjSourcing({
        productName: p.title ?? `AliExpress product ${p.aliId}`,
        productImage: p.imageUrl as string, // adaylar görselli olarak seçildi
        productUrl: `https://www.aliexpress.com/item/${p.aliId}.html`,
        priceUsd: p.aliCostUsd,
        thirdProductId: p.aliId,
      });
      const data = { status: "pending", externalRequestId: sourcingId, failReason: null, submittedAt: new Date() };
      await prisma.supplierSourcingRequest.upsert({ where, create: { depotProductId: p.id, provider: "cj", ...data }, update: data });
      sent += 1;
    } catch (err) {
      const data = { status: "submit_failed", failReason: errText(err), submittedAt: new Date() };
      await prisma.supplierSourcingRequest.upsert({ where, create: { depotProductId: p.id, provider: "cj", ...data }, update: data });
      log(`Sourcing gönderilemedi (${p.aliId}): ${errText(err)}`);
      // CJ günlük kotası doldu → bu tur daha fazla deneme
      if (/limit|quota|times/i.test(errText(err))) break;
    }
  }
  if (candidates.length > 0) log(`Sourcing: ${sent}/${candidates.length} talep gönderildi (bugün ${sentToday + sent}/${SOURCING_DAILY_LIMIT})`);
}

// ── 2) Bekleyen talepleri sorgula ────────────────────────────────────────────
async function pollSourcing(log: Log): Promise<void> {
  const pending = await prisma.supplierSourcingRequest.findMany({
    where: { provider: "cj", status: "pending", externalRequestId: { not: null } },
    select: { id: true, depotProductId: true, externalRequestId: true, submittedAt: true, createdAt: true },
    orderBy: { updatedAt: "asc" },
    take: POLL_BATCH,
  });
  if (pending.length === 0) return;

  let records;
  try {
    records = await queryCjSourcingList(pending.map((r) => r.externalRequestId as string));
  } catch (err) {
    // CJ, partideki id'lerin HİÇBİRİNİ bulamazsa hata döner → aynı parti her turda
    // takılmasın: sıranın sonuna al, süresi dolanları kapat
    log(`Sourcing sorgusu başarısız: ${errText(err)}`);
    for (const req of pending) await rotateOrGiveUp(req, `CJ sorgusu: ${errText(err)}`);
    return;
  }
  const byId = new Map(records.map((r) => [r.sourceId, r]));

  let found = 0;
  let failed = 0;
  for (const req of pending) {
    const rec = byId.get(req.externalRequestId as string);
    const outcome = mapSourcingStatus(rec?.sourceStatus);
    try {
      if (outcome === "found" && rec?.cjProductId) {
        await registerSupplier(req.depotProductId, rec.cjProductId, rec.cjVariantSku, log);
        await prisma.supplierSourcingRequest.update({ where: { id: req.id }, data: { status: "found", failReason: null } });
        found += 1;
      } else if (outcome === "failed") {
        await prisma.supplierSourcingRequest.update({
          where: { id: req.id },
          data: { status: "failed", failReason: rec?.failReasonStr ?? "CJ ürünü bulamadı" },
        });
        failed += 1;
      } else if (await rotateOrGiveUp(req, "CJ 14 günde sonuç vermedi")) {
        failed += 1;
      }
    } catch (err) {
      // Bulundu ama kaydedilemedi (varyant eşleşmedi / fiyat yok / CJ hatası): takılmasın
      log(`Sourcing sonucu işlenemedi (${req.externalRequestId}): ${errText(err)}`);
      if (await rotateOrGiveUp(req, `Kaydedilemedi: ${errText(err)}`)) failed += 1;
    }
  }
  log(`Sourcing sorgusu: ${pending.length} bekleyen | ${found} bulundu | ${failed} başarısız`);
}

/**
 * Talebi sıranın sonuna alır (updatedAt güncellenir); 14 günü aşmışsa "failed" yapar.
 * Kapatıldıysa true.
 */
async function rotateOrGiveUp(
  req: { id: string; submittedAt: Date | null; createdAt: Date },
  reason: string
): Promise<boolean> {
  const expired = Date.now() - (req.submittedAt ?? req.createdAt).getTime() > SOURCING_GIVE_UP_AFTER_MS;
  await prisma.supplierSourcingRequest
    .update({
      where: { id: req.id },
      data: expired ? { status: "failed", failReason: reason.slice(0, 500) } : { status: "pending" },
    })
    .catch(() => {});
  return expired;
}

/** CJ ürününü (doğru varyantıyla) tedarikçi olarak kaydeder ve hemen stok/kargo tazeler. */
async function registerSupplier(depotProductId: string, cjProductId: string, cjVariantSku: string | null, log: Log) {
  const detail = await getCjProductDetail(cjProductId);
  const variant = findVariant(detail.variants, { sku: cjVariantSku });
  if (!variant) throw new Error(`CJ varyantı eşleşmedi (sku=${cjVariantSku ?? "yok"})`);
  if (variant.variantSellPrice === null) throw new Error("CJ varyant fiyatı yok");
  const costUsd = variant.variantSellPrice;

  const supplier = await prisma.productSupplier.upsert({
    where: {
      depotProductId_provider_externalVariantId: { depotProductId, provider: "cj", externalVariantId: variant.vid },
    },
    create: {
      depotProductId,
      provider: "cj",
      externalProductId: detail.pid,
      externalVariantId: variant.vid,
      variantSku: variant.variantSku,
      costUsd,
    },
    update: { externalProductId: detail.pid, variantSku: variant.variantSku, costUsd },
  });
  // İlk fiyatlama: ürün Shopify'da CJ'ye geçebilir mi, hemen değerlendir
  if (await refreshSupplier(supplier, log, costUsd)) await resyncShopify(depotProductId, log);
}

// ── 3) Stok / fiyat / kargo tazele ───────────────────────────────────────────
interface SupplierRow {
  id: string;
  depotProductId: string;
  externalProductId: string;
  externalVariantId: string;
  costUsd: number;
  shippingUsd: number | null;
  stockStatus: string;
}

/** İlk kargo seçeneği olan depoyu bulur (en fazla MAX_WAREHOUSE_TRIES deneme). */
async function findShippableWarehouse(vid: string, stock: Record<string, number>) {
  for (const candidate of shipFromCandidates(stock).slice(0, MAX_WAREHOUSE_TRIES)) {
    const shipping = pickCheapestFreight(
      await getCjFreightOptions({ vid, fromCountryCode: candidate.country, toCountryCode: "US" })
    );
    if (shipping) return { ...candidate, shipping };
  }
  return null;
}

/** Tedarikçiyi CJ'den tazeler; ürünün Shopify'da yeniden senkronlanması gerekiyorsa true. */
async function refreshSupplier(s: SupplierRow, log: Log, knownCostUsd?: number): Promise<boolean> {
  try {
    let costUsd = knownCostUsd ?? null;
    if (costUsd === null) {
      const detail = await getCjProductDetail(s.externalProductId);
      costUsd = findVariant(detail.variants, { vid: s.externalVariantId })?.variantSellPrice ?? null;
    }
    // Fiyatı okunamayan ürün maliyetsiz sayılıp zararına satılmasın
    if (costUsd === null || costUsd <= 0) throw new Error("CJ varyant fiyatı okunamadı (ürün kaldırılmış olabilir)");

    const stock = variantStockByCountry(await getCjInventoryByPid(s.externalProductId), s.externalVariantId);
    const warehouse = await findShippableWarehouse(s.externalVariantId, stock);
    const hasStock = Object.values(stock).some((q) => q > 0);
    // ABD'ye kargo seçeneği yoksa ürün bizim için gönderilemez = stok yok sayılır
    const stockQty = warehouse?.qty ?? 0;
    const stockStatus = stockStatusFromQty(stockQty);

    await prisma.productSupplier.update({
      where: { id: s.id },
      data: {
        costUsd,
        stockQty,
        stockStatus,
        fromCountryCode: warehouse?.country ?? null,
        ...(warehouse
          ? {
              shippingUsd: warehouse.shipping.priceUsd,
              logisticName: warehouse.shipping.logisticName,
              shippingDays: warehouse.shipping.aging,
            }
          : {}),
        lastCheckedAt: new Date(),
        lastError: hasStock && !warehouse ? "ABD'ye kargo seçeneği yok" : null,
      },
    });

    const sellableChanged = (s.stockStatus === "out") !== (stockStatus === "out");
    const oldTotal = s.costUsd + (s.shippingUsd ?? 0);
    const newTotal = costUsd + (warehouse?.shipping.priceUsd ?? s.shippingUsd ?? 0);
    const costChanged = oldTotal > 0 && Math.abs(newTotal - oldTotal) / oldTotal > COST_CHANGE_RATIO;
    const firstPricing = s.shippingUsd === null && warehouse !== null;
    return sellableChanged || costChanged || firstPricing;
  } catch (err) {
    // Tazelenemeyen tedarikçinin eski "stokta" bilgisine GÜVENİLMEZ → stok yok say
    await prisma.productSupplier
      .update({
        where: { id: s.id },
        data: { stockStatus: "out", stockQty: 0, lastError: errText(err), lastCheckedAt: new Date() },
      })
      .catch(() => {});
    log(`Tedarikçi tazelenemedi (${s.externalProductId}): ${errText(err)}`);
    return s.stockStatus !== "out"; // satılabilir görünüyorduysa Shopify hemen güncellensin
  }
}

/** Shopify listelemelerini depodaki son AliExpress verisiyle hemen yeniden senkronlar. */
async function resyncShopify(depotProductId: string, log: Log): Promise<void> {
  const p = await prisma.amazonDepotProduct.findUnique({
    where: { id: depotProductId },
    select: { aliCostUsd: true, aliShippingUsd: true, aliStockStatus: true, aliStockQty: true, status: true },
  });
  if (!p || p.status === "rejected") return;
  try {
    await syncShopifyListings(
      depotProductId,
      {
        costUsd: p.aliCostUsd,
        shippingUsd: p.aliShippingUsd,
        stockStatus: p.aliStockStatus as AliStockStatus,
        stockQty: p.aliStockQty,
      },
      log
    );
  } catch (err) {
    log(`Shopify yeniden senkronlanamadı (${depotProductId}): ${errText(err)}`);
  }
}

async function refreshSuppliers(log: Log): Promise<void> {
  const now = Date.now();
  const suppliers = await prisma.productSupplier.findMany({
    where: {
      provider: "cj",
      depotProduct: ON_SHOPIFY,
      OR: [
        { lastCheckedAt: null },
        { lastCheckedAt: { lt: new Date(now - REFRESH_AFTER_MS) } },
        { stockStatus: "low", lastCheckedAt: { lt: new Date(now - REFRESH_LOW_STOCK_AFTER_MS) } },
      ],
    },
    select: {
      id: true,
      depotProductId: true,
      externalProductId: true,
      externalVariantId: true,
      costUsd: true,
      shippingUsd: true,
      stockStatus: true,
    },
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
    take: REFRESH_BATCH,
  });

  const toReevaluate = new Set<string>();
  for (const s of suppliers) {
    if (await refreshSupplier(s, log)) toReevaluate.add(s.depotProductId);
  }
  for (const id of toReevaluate) await resyncShopify(id, log);
  if (suppliers.length > 0) {
    log(`Tedarikçi tazeleme: ${suppliers.length} kontrol | ${toReevaluate.size} ürün yeniden değerlendirmede`);
  }
}

async function processCjSuppliers(job: Job<CjSuppliersJobData>): Promise<void> {
  const log: Log = (msg) => void job.log(msg);
  if (!isCjConfigured()) {
    log("CJ_API_KEY tanımlı değil — atlandı");
    return;
  }
  // Satıcının "CJ'de ara" tıklaması: yalnız sıradaki talepleri hemen gönder
  if (job.data._trigger === "sourcing") {
    await submitSourcing(log, true);
    return;
  }
  // Sıra: önce yeni bulunanlar (anında stok tazelemesiyle), sonra eski tedarikçiler, en son yeni talepler
  await pollSourcing(log);
  await refreshSuppliers(log);
  await submitSourcing(log);
}

export function createCjSuppliersWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<CjSuppliersJobData>("cj-suppliers", processCjSuppliers, {
    connection,
    concurrency: 1, // CJ hız limiti hesap başına — paralel tur anlamsız
    lockDuration: 30 * 60 * 1000, // tur ~10-15 dk sürebilir (QPS=1)
  });

  worker.on("completed", (job) => console.log(`[cj-suppliers] ✓ ${job.id}`));
  worker.on("failed", (job, err) => console.error(`[cj-suppliers] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[cj-suppliers] worker hatası:", err));

  return worker;
}
