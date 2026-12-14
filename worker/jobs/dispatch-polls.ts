// dispatch-polls worker — stok takibinin kalbi. Her 5 dakikada bir çalışır.
//
// 3 görev yapar:
//   1) BAYAT-VERİ KORUMASI: çok uzun süredir taranamayan AKTİF ürünleri güvenlik için
//      duraklat (eBay'e qty 0) → oversell önle.
//   2) NORMAL TARAMA: aktif ürünleri tier'a göre poll-product'a gönder.
//        hot 15dk / normal 2sa / dead 12sa
//   3) AUTO-RECOVERY: stok/fiyat kaynaklı DURAKLATILMIŞ ürünleri saatte bir yeniden
//      değerlendir → düzelmişse poll-product otomatik geri açar.
//
// Güvenlik: hiçbir token/secret loglanmaz.

import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pollProductQueue, updateListingQueue } from "@/lib/queues";
import { notifyScraperFailing } from "@/lib/admin-notify";
import { chunk, QUEUE_CHUNK } from "@/lib/batch";
import type { DispatchPollsJobData, PollProductJobData } from "@/lib/queues";
import { isScannerPrimary } from "@/lib/ops/settings";
import { OPERATIONAL_STORE_WHERE } from "@/lib/ebay/listing-eligibility";

// EKLENTİLER ANA KAYNAK modu (Kaptan Paneli › Ayarlar, admin açar): stok kontrolünü VDS
// eklentileri yapar; ScrapingBee yalnız YEDEK — eklentilerin 20 saattir bakamadığı ürünlere
// bakar (24 saat kuralı bozulmasın). Bayat-veri koruması da 30 saate gevşer.
const BACKUP_THRESHOLD_MS = 20 * 60 * 60 * 1000;
const BACKUP_STALE_MS = 30 * 60 * 60 * 1000;

// "Takibe değer" listing — stok kontrol SADECE yüklenmiş/yayın hattındaki
// ürünler için çalışır. Hiç böyle listing'i olmayan ürün (yayına hiç çıkmamış,
// tüm listeleri kapatılmış ya da hatayla bloke = boşta duran) taranmaz →
// boşuna ScrapingBee kredisi yakılmaz.
// Kapalı (abonelik ödenmedi) / bağlantısı kopuk mağaza ilanları HİÇ sayılmaz: tarama kredisi
// harcanmaz. Ürünün operasyonel bir mağazada da ilanı varsa o ilan sayıldığı için ürün taranır.
const TRACKABLE_LISTING: Prisma.ListingWhereInput = {
  ebayAccount: OPERATIONAL_STORE_WHERE,
  OR: [
    // eBay'de yayınlanmış ve kapatılmamış → oversell riski var, durumu ne olursa olsun izle
    { ebayListingId: { not: null }, status: { not: "ended" } },
    // Yayın hattında (aktif) → ilk yayın / fiyat-stok güncellemesi bu taramayla olur
    { status: "active" },
    // Stok sebebiyle duraklatılmış, eBay hatası yok, mağazası aktif (üstteki filtre) → auto-recovery adayı
    { status: "paused", lastEbayError: null },
  ],
};

const TIER_THRESHOLDS_MS = {
  hot: 15 * 60 * 1000,        // 15 dakika
  normal: 2 * 60 * 60 * 1000, // 2 saat
  dead: 12 * 60 * 60 * 1000,  // 12 saat
} as const;

// Tier başına tur bütçesi — hot ASLA aç kalmasın diye cömert; dead düşük.
const TIER_BUDGET = { hot: 600, normal: 300, dead: 100 } as const;

// Bayat-veri eşiği: aktif ama bu kadar süredir başarıyla taranamamış → güvenlik duraklatması.
const STALE_MS = 6 * 60 * 60 * 1000; // 6 saat
const STALE_MAX_PER_RUN = 300;

// Auto-recovery: duraklatılmış ürün bu kadar süre sonra yeniden denenir.
const RECOVERY_MS = 60 * 60 * 1000; // 1 saat
const RECOVERY_BUDGET = 150;
const RECOVERABLE_REASONS = ["out_of_stock", "low_stock", "price_spike", "floor", "stale"];

// ── 1) Bayat-veri koruması ──────────────────────────────────────────────────
async function guardStaleProducts(now: Date, scannerPrimary: boolean): Promise<number> {
  const cutoff = new Date(now.getTime() - (scannerPrimary ? BACKUP_STALE_MS : STALE_MS));
  const stale = await prisma.product.findMany({
    // listings-şartı olmadan boşta duran (artık taranmayan) ürünler burada
    // yanlış "tarama bozuk" alarmı üretirdi — onlar da kapsam dışı.
    where: {
      status: "active",
      lastScrapedAt: { lt: cutoff },
      listings: { some: TRACKABLE_LISTING },
    },
    select: { id: true, asin: true },
    take: STALE_MAX_PER_RUN,
  });
  if (stale.length === 0) return 0;

  const ids = stale.map((p) => p.id);

  // eBay'de yayında olan listing'leri qty 0'a çekmek için önce bul
  const listings = await prisma.listing.findMany({
    where: { productId: { in: ids }, status: "active", ebayAccount: OPERATIONAL_STORE_WHERE },
    select: { id: true, currentPrice: true, ebayListingId: true },
  });

  // SIRA KRİTİK: ÖNCE eBay'i güvene al (qty 0 işi Redis'te kalıcı), SONRA DB'yi
  // paused yap. Enqueue ile DB-update arasında çökersek ürün/listing "active"
  // kalır → sonraki tarama tekrar bu koruyu çalıştırır (jobId stable → idempotent).
  // Ters sırada (önce DB paused) çökersek eBay'de ürün satılabilir kalır VE re-run
  // status:active filtresine takılmaz = KALICI OVERSELL.
  const pauseJobs = listings
    .filter((l) => l.ebayListingId)
    .map((l) => ({
      name: "update-listing" as const,
      data: { listingId: l.id, price: l.currentPrice ?? 0, qty: 0 },
      opts: { jobId: `pause-listing-${l.id}` },
    }));
  for (const part of chunk(pauseJobs, QUEUE_CHUNK)) {
    await updateListingQueue.addBulk(part);
  }

  await prisma.product.updateMany({
    where: { id: { in: ids } },
    data: { status: "paused", pauseReason: "stale" },
  });
  await prisma.listing.updateMany({
    where: { productId: { in: ids }, status: "active", ebayAccount: OPERATIONAL_STORE_WHERE },
    data: { status: "paused", currentQty: 0 },
  });

  // Admin'e tek (dedup'lı) uyarı — tarama bozuk olabilir
  await notifyScraperFailing(stale[0].asin, `${stale.length} ürün 6+ saattir taranamadı`).catch(() => {});

  return stale.length;
}

// ── 2) Normal tarama (tier'a göre) ──────────────────────────────────────────
async function dispatchActive(now: Date, scannerPrimary: boolean): Promise<number> {
  const jobs: { name: "poll-product"; data: PollProductJobData; opts: { jobId: string } }[] = [];
  for (const [tier, tierMs] of Object.entries(TIER_THRESHOLDS_MS)) {
    const budget = TIER_BUDGET[tier as keyof typeof TIER_BUDGET];
    // Yedek modda sıcak (hot) ürünler normal eşikte kalır: hızlı fiyat/stok değişen ürün 20 saat beklemesin
    const thresholdMs = scannerPrimary && tier !== "hot" ? Math.max(tierMs, BACKUP_THRESHOLD_MS) : tierMs;
    const cutoff = new Date(now.getTime() - thresholdMs);

    const products = await prisma.product.findMany({
      where: {
        status: "active",
        pollTier: tier,
        OR: [{ lastScrapedAt: null }, { lastScrapedAt: { lt: cutoff } }],
        listings: { some: TRACKABLE_LISTING },
      },
      select: { id: true },
      take: budget,
      orderBy: { lastScrapedAt: { sort: "asc", nulls: "first" } },
    });

    for (const p of products) {
      // jobId stable → aynı ürün zaten kuyruktaysa tekrar eklenmez (idempotent).
      jobs.push({ name: "poll-product", data: { productId: p.id }, opts: { jobId: `poll-product-${p.id}` } });
    }
  }
  // Sıralı .add() yerine parçalı addBulk — bütçe büyütülse bile Redis'e tek tur.
  for (const part of chunk(jobs, QUEUE_CHUNK)) {
    await pollProductQueue.addBulk(part);
  }
  return jobs.length;
}

// ── 3) Auto-recovery (duraklatılmış stok/fiyat ürünleri) ────────────────────
async function dispatchRecovery(now: Date, scannerPrimary: boolean): Promise<number> {
  const cutoff = new Date(now.getTime() - (scannerPrimary ? BACKUP_THRESHOLD_MS : RECOVERY_MS));
  const products = await prisma.product.findMany({
    where: {
      status: "paused",
      pauseReason: { in: RECOVERABLE_REASONS },
      OR: [{ lastScrapedAt: null }, { lastScrapedAt: { lt: cutoff } }],
      listings: { some: TRACKABLE_LISTING },
    },
    select: { id: true },
    take: RECOVERY_BUDGET,
    orderBy: { lastScrapedAt: { sort: "asc", nulls: "first" } },
  });

  const jobs = products.map((p) => ({
    name: "poll-product" as const,
    data: { productId: p.id, recovery: true } as PollProductJobData,
    opts: { jobId: `poll-product-${p.id}` },
  }));
  for (const part of chunk(jobs, QUEUE_CHUNK)) {
    await pollProductQueue.addBulk(part);
  }
  return jobs.length;
}

async function processDispatchPolls(job: Job<DispatchPollsJobData>): Promise<void> {
  const now = new Date();

  const scannerPrimary = await isScannerPrimary().catch(() => false);
  const staled = await guardStaleProducts(now, scannerPrimary);
  const active = await dispatchActive(now, scannerPrimary);
  const recovered = await dispatchRecovery(now, scannerPrimary);

  await job.log(`mod=${scannerPrimary ? "eklenti-ana/scrapingbee-yedek" : "scrapingbee"} | bayat-duraklatma=${staled} | normal-tarama=${active} | recovery=${recovered}`);
  console.log(`[dispatch-polls] bayat=${staled} | tarama=${active} | recovery=${recovered}`);
}

export function createDispatchPollsWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<DispatchPollsJobData>("dispatch-polls", processDispatchPolls, {
    connection,
    concurrency: 1,
  });

  worker.on("completed", (job) => console.log(`[dispatch-polls] ✓ ${job.id}`));
  worker.on("failed", (job, err) =>
    console.error(`[dispatch-polls] ✗ ${job?.id} | ${err.message}`)
  );
  worker.on("error", (err) => console.error("[dispatch-polls] Worker hatası:", err));

  return worker;
}
