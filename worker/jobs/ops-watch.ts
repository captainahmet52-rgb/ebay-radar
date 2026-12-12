// ops-watch worker — "watch" (10 dk): bot/eklenti nöbeti + bilgi bildirimleri;
// "summary" (her akşam): sahibe günün özeti; "limits" (her gün): eBay satış limiti yenileme. Ayrıntı: src/lib/ops/watch.ts
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { runOpsWatch, sendDailySummary } from "@/lib/ops/watch";
import { refreshAllAccountLimits } from "@/lib/ebay/selling-limits";
import { cleanupOldListingEvents } from "@/lib/listing-events";
import type { OpsWatchJobData } from "@/lib/queues";

async function processOpsWatch(job: Job<OpsWatchJobData>): Promise<void> {
  if (job.name === "summary") {
    await sendDailySummary();
    return;
  }
  if (job.name === "limits") {
    // Günlük: tüm aktif mağazaların eBay satış limiti + önerilen yükleme planı
    const r = await refreshAllAccountLimits();
    await job.log(`limitler yenilendi: ${r.refreshed}/${r.total} (başarısız ${r.failed})`);
    return;
  }
  if (job.name === "events-cleanup") {
    // Günlük: 90 günden eski ilan olayları (Stok & Fiyat günlüğü) parça parça silinir
    const deleted = await cleanupOldListingEvents();
    await job.log(`eski ilan olayları silindi: ${deleted}`);
    return;
  }
  const errors = await runOpsWatch();
  if (errors.length) await job.log(`hatalar: ${errors.join(" | ")}`);
}

export function createOpsWatchWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<OpsWatchJobData>("ops-watch", processOpsWatch, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[ops-watch] ✗ ${job?.name} | ${err.message}`));
  worker.on("error", (err) => console.error("[ops-watch] Worker hatası:", err));
  return worker;
}
