// ebay-listing-recheck worker — kullanıcı "İlanlarımı yeniden kontrol et"e basınca. Ayrıntı: src/lib/ebay/listing-recheck.ts
import { Worker } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { runListingRecheck } from "@/lib/ebay/listing-recheck";
import type { EbayListingRecheckJobData } from "@/lib/queues";

export function createEbayListingRecheckWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EbayListingRecheckJobData>("ebay-listing-recheck", (job) => runListingRecheck(job.data), {
    connection,
    concurrency: 2,
  });
  worker.on("failed", (job, err) => console.error(`[ebay-listing-recheck] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[ebay-listing-recheck] worker hatası:", err));
  return worker;
}
