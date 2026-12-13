// partner-watch worker — 5 dakikada bir:
//   1) runDueReminders: vakti gelen partner hatırlatmalarını Telegram'a gönder
//   2) runCoachReports: 20:00–21:59 (İstanbul) akşam koç raporu (günde bir kez, benzersiz anahtarla)
// Her adım kendi try/catch'inde: biri düşerse diğeri yine çalışır.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { runCoachReports } from "@/lib/partner/coach";
import { runDueReminders } from "@/lib/partner/reminders";
import type { PartnerWatchJobData } from "@/lib/queues";

async function step(name: string, errors: string[], run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[partner-watch] ${name} hatası:`, msg);
    errors.push(`${name}: ${msg}`);
    return null;
  }
}

async function processPartnerWatch(job: Job<PartnerWatchJobData>): Promise<void> {
  const now = new Date();
  const errors: string[] = [];
  const reminders = await step("hatırlatmalar", errors, () => runDueReminders(now));
  if (reminders) await job.log(`hatırlatmalar: ${JSON.stringify(reminders)}`);
  const coach = await step("koç raporları", errors, () => runCoachReports(now));
  if (coach) await job.log(`koç: ${JSON.stringify(coach)}`);
  if (errors.length) await job.log(`hatalar: ${errors.join(" | ")}`);
}

export function createPartnerWatchWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<PartnerWatchJobData>("partner-watch", processPartnerWatch, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[partner-watch] ✗ ${job?.name} | ${err.message}`));
  worker.on("error", (err) => console.error("[partner-watch] Worker hatası:", err));
  return worker;
}
