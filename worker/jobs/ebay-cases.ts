// ebay-cases worker — her 30 dk: aktif mağazaların açık eBay talepleri (ürün gelmedi / iade / vaka)
// EbayCase'e eşitlenir; yeni talep ve 24 saat kala hatırlatma Telegram'a gider.
// Mağazalar 5'erli paralel, biri hata verirse diğerleri sürer. Ayrıntı: src/lib/ebay/cases.ts
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { syncAccountCases, syncAllCases } from "@/lib/ebay/cases";
import type { EbayCasesJobData } from "@/lib/queues";

async function processEbayCases(job: Job<EbayCasesJobData>): Promise<void> {
  if (job.data.ebayAccountId) {
    const s = await syncAccountCases(job.data.ebayAccountId);
    await job.log(`bulunan ${s.found}, yeni ${s.created}, kapanan ${s.closed}, bildirim ${s.notified}${s.errors.length ? ` | hata: ${s.errors.join(" | ")}` : ""}`);
    return;
  }
  const r = await syncAllCases();
  await job.log(`Bitti: ${r.total} mağaza, ${r.ok} başarılı, ${r.failed} hata, ${r.notified} bildirim`);
  for (const line of r.logs.slice(0, 50)) await job.log(line);
}

export function createEbayCasesWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EbayCasesJobData>("ebay-cases", processEbayCases, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[ebay-cases] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[ebay-cases] worker hatası:", err));
  return worker;
}
