// verify-import-match worker — tek ImportedListing'i Amazon'dan doğrula (SIFIR HATA).
// Amazon verisi VDS ürün eklentisinden gelir (24 saatten taze sonuç); henüz yoksa iş sınırlı
// sayıda ertelenir — "review"a düşürülmez. Diğer geçici hatalar BullMQ yeniden denemesine kalır.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { verifyMatch } from "@/lib/ebay/listing-import";
import { AmazonDataPendingError } from "@/lib/scanner/live-product";
import { verifyImportMatchQueue, type VerifyImportMatchJobData } from "@/lib/queues";

const PENDING_DELAY_MS = 15 * 60_000;
const MAX_PENDING_WAITS = 96; // 96 × 15 dk = 24 saat

async function processVerifyImportMatch(job: Job<VerifyImportMatchJobData>): Promise<void> {
  const { importedListingId } = job.data;
  try {
    await verifyMatch(importedListingId);
  } catch (err) {
    if (!(err instanceof AmazonDataPendingError)) throw err; // BullMQ retry etsin
    const waits = (job.data.waits ?? 0) + 1;
    if (waits > MAX_PENDING_WAITS) {
      job.log(`Eklenti 24 saattir cevap vermedi — ilan 'pending' kaldı: ${importedListingId}`);
      return;
    }
    await verifyImportMatchQueue.add(
      "verify-import-match",
      { importedListingId, waits },
      { delay: PENDING_DELAY_MS, jobId: `verify-import-match-${importedListingId}-w${waits}` }
    );
    job.log(`Amazon verisi eklentiden bekleniyor — 15 dk sonra tekrar (${waits}. bekleme)`);
  }
}

export function createVerifyImportMatchWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<VerifyImportMatchJobData>(
    "verify-import-match",
    processVerifyImportMatch,
    {
      connection,
      concurrency: 3,
      // Kuyruğu boğmamak için hız limiti
      limiter: { max: 10, duration: 1000 },
    }
  );

  worker.on("completed", (job) => {
    console.log(`[verify-import-match] ✓ ${job.id} | ${job.data.importedListingId}`);
  });
  worker.on("failed", (job, err) => {
    console.error(`[verify-import-match] ✗ ${job?.id} | ${job?.data.importedListingId} | ${err.message}`);
  });
  worker.on("error", (err) => {
    console.error(`[verify-import-match] Worker hatası:`, err);
  });

  return worker;
}
