// listing-health worker — her gün 05:00 UTC: tüm aktif mağazalar için
// Hesap Kalkanı → ilan trafiği → İlan Doktoru → Rotasyon. Mağaza başına 3 eş zamanlı;
// bir mağazanın hatası diğerlerini durdurmaz. "Şimdi çalıştır" tek mağaza için aynı kuyruğa düşer.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { runBatched } from "@/lib/batch";
import { globalAiCapFromEnv } from "@/lib/listing-health/doctor";
import { startOfUtcDay } from "@/lib/listing-health/doctor-run";
import { runStoreHealth, type StoreRunSummary } from "@/lib/listing-health/run-store";
import type { ListingHealthJobData } from "@/lib/queues";

const STORE_CONCURRENCY = 3;
const ACCOUNT_PAGE = 200;

async function processListingHealth(job: Job<ListingHealthJobData>): Promise<void> {
  const now = new Date();
  const budget = {
    globalSeoToday: await prisma.listingEvent.count({
      where: { type: "doctor_seo", createdAt: { gte: startOfUtcDay(now) } },
    }),
    globalCap: globalAiCapFromEnv(process.env.DOCTOR_DAILY_AI_CAP),
  };

  const results: StoreRunSummary[] = [];
  if (job.data.ebayAccountId) {
    results.push(await runStoreHealth(job.data.ebayAccountId, budget, now));
  } else {
    let cursor: string | undefined;
    for (;;) {
      const accounts = await prisma.ebayAccount.findMany({
        where: { isActive: true },
        select: { id: true },
        orderBy: { id: "asc" },
        take: ACCOUNT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (accounts.length === 0) break;
      cursor = accounts[accounts.length - 1].id;
      const part = await runBatched(accounts, STORE_CONCURRENCY, (a) => runStoreHealth(a.id, budget, now));
      results.push(...part);
      if (accounts.length < ACCOUNT_PAGE) break;
    }
  }

  const ok = results.filter((r) => !r.skipped && !r.message.startsWith("Hata")).length;
  const seo = results.reduce((n, r) => n + (r.doctor?.seo ?? 0), 0);
  const price = results.reduce((n, r) => n + (r.doctor?.price ?? 0), 0);
  const rotated = results.reduce((n, r) => n + (r.rotation?.ended ?? 0), 0);
  const skipped = results.filter((r) => r.skipped).length;
  await job.log(
    `Bitti: ${results.length} mağaza (${ok} tam, ${skipped} atlandı) | ${seo} başlık, ${price} fiyat tedavisi, ${rotated} rotasyon | AI bugün ${budget.globalSeoToday}/${budget.globalCap}`
  );
}

export function createListingHealthWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<ListingHealthJobData>("listing-health", processListingHealth, {
    connection,
    concurrency: 1,
  });
  worker.on("failed", (job, err) => console.error(`[listing-health] ✗ ${job?.id} | ${err.message}`));
  worker.on("error", (err) => console.error("[listing-health] worker hatası:", err));
  return worker;
}
