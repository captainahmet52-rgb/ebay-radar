// dispatch-polls worker — her 5 dakikada bir çalışır; tek görevi BAYAT-VERİ KORUMASI.
//
// Stok/fiyat taramasını VDS stok eklentileri yapar (scanner/stock.ts kirası → poll-product, `prefetched`
// ile). Burada yalnız: eklentilerin uzun süredir bakamadığı AKTİF ürünleri güvenlik için duraklat
// (eBay'e qty 0) → bayat veriyle oversell önle. Eklentiler döngüyü tamamlayınca poll-product
// duraklatılmış ürünü (recovery) yeniden açar.
//
// Güvenlik: hiçbir token/secret loglanmaz.

import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { updateListingQueue } from "@/lib/queues";
import { notifyScraperFailing } from "@/lib/admin-notify";
import { chunk, QUEUE_CHUNK } from "@/lib/batch";
import type { DispatchPollsJobData } from "@/lib/queues";
import { OPERATIONAL_STORE_WHERE } from "@/lib/ebay/listing-eligibility";
import { TRACKABLE_LISTING } from "@/lib/scanner/trackable";

// Bayat-veri eşiği: aktif ama bu kadar süredir başarıyla taranamamış → güvenlik duraklatması.
// (Eklentiler 24 saatte bir tur bitirir; 30 saat = bir tur + pay.)
const STALE_MS = 30 * 60 * 60 * 1000;
const STALE_MAX_PER_RUN = 300;

// ── Bayat-veri koruması ─────────────────────────────────────────────────────
async function guardStaleProducts(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_MS);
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
      // Bitmiş/düşmüş iş kuyrukta kalırsa aynı jobId tekrar eklenemez → stok sıfırlanmaz (oversell)
      opts: { jobId: `pause-listing-${l.id}`, removeOnComplete: true, removeOnFail: true },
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
  await notifyScraperFailing(stale[0].asin, `${stale.length} ürün 30+ saattir taranamadı`).catch(() => {});

  return stale.length;
}

async function processDispatchPolls(job: Job<DispatchPollsJobData>): Promise<void> {
  const staled = await guardStaleProducts(new Date());
  await job.log(`bayat-duraklatma=${staled}`);
  console.log(`[dispatch-polls] bayat=${staled}`);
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
