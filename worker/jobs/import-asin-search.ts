// import-asin-search worker — SKU'sunda ASIN olmayan ilanların Amazon başlık araması (10 dk).
// VDS ASIN-toplayıcı eklentisi aramaları yapar (ScanRequest kind "keyword"); bu job biten
// sonuçları ilanlara eşleştirir, bulunan ASIN'leri mevcut doğrulama yoluna (verify-import-match)
// devreder ve eski "unmatched" ilanları kademeli aramaya alır. Scraper (para) KULLANMAZ.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { runImportAsinSearch } from "@/lib/ebay/import-asin-search";
import type { ImportAsinSearchJobData } from "@/lib/queues";

async function processImportAsinSearch(job: Job<ImportAsinSearchJobData>): Promise<void> {
  const s = await runImportAsinSearch();
  await job.log(
    `incelenen=${s.examined} pending=${s.pending} unmatched=${s.unmatched} ` +
      `eski-aramaya-alınan=${s.requeued} kısa-başlık=${s.shortTitle} sku-asin=${s.skuAsinFound}`
  );
}

export function createImportAsinSearchWorker(connection: ConnectionOptions): Worker {
  // concurrency 1: aynı anda tek çalıştırma → iki run aynı ilanları çift işlemez.
  const worker = new Worker<ImportAsinSearchJobData>("import-asin-search", processImportAsinSearch, {
    connection,
    concurrency: 1,
  });
  worker.on("failed", (job, err) => console.error(`[import-asin-search] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[import-asin-search] Worker hatası:", err));
  return worker;
}
