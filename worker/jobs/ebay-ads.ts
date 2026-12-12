// ebay-ads worker — günde 1 kez (ve reklam açılınca tek mağaza için): Promoted Listings Standard
// kampanyasına mağazanın aktif ilanlarını ekler. Uygunluk hataları mağaza başına kaydedilir.
// Ayrıntı: src/lib/ebay/marketing.ts
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { syncAccountAds, syncAllAds } from "@/lib/ebay/marketing";
import type { EbayAdsJobData } from "@/lib/queues";

async function processEbayAds(job: Job<EbayAdsJobData>): Promise<void> {
  if (job.data.ebayAccountId) {
    const r = await syncAccountAds(job.data.ebayAccountId);
    await job.log(
      r.skipped
        ? `atlandı: ${r.skipped}`
        : `eklendi ${r.outcome.created}, zaten ${r.outcome.alreadyExists}, uygun değil ${r.outcome.failed}${r.error ? ` | hata: ${r.error}` : ""}`
    );
    return;
  }
  const r = await syncAllAds();
  await job.log(`Bitti: ${r.total} mağaza, ${r.skipped} atlandı, ${r.failed} hata, ${r.created} yeni reklam`);
  for (const line of r.logs.slice(0, 50)) await job.log(line);
}

export function createEbayAdsWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EbayAdsJobData>("ebay-ads", processEbayAds, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[ebay-ads] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[ebay-ads] worker hatası:", err));
  return worker;
}
