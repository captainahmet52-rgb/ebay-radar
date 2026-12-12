// ops-watch worker — "watch" (10 dk): bot/eklenti nöbeti + bilgi bildirimleri;
// "summary" (her akşam): sahibe günün özeti. Ayrıntı: src/lib/ops/watch.ts
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { runOpsWatch, sendDailySummary } from "@/lib/ops/watch";
import type { OpsWatchJobData } from "@/lib/queues";

async function processOpsWatch(job: Job<OpsWatchJobData>): Promise<void> {
  if (job.name === "summary") {
    await sendDailySummary();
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
