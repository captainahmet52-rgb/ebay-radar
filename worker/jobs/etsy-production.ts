import { Job, Worker, type ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { etsyProductionQueue, type EtsyProductionJobData } from "@/lib/queues";
import { produceEtsyProduct } from "@/lib/etsy/produce-product";
import { etsyQuota } from "@/lib/etsy/quota";
import { ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";

// Her deneme ücretli görsel/AI kotası harcayabilir; hata sonrası sık tekrar denenmez.
const FAILURE_RETRY_DELAY_MS = 30 * 60 * 1000;

async function processJob(job: Job<EtsyProductionJobData>): Promise<void> {
  if (job.name === "dispatch") {
    const now = new Date();
    const stores = await prisma.etsyStore.findMany({
      where: {
        status: "active", paymentStatus: "paid", automationActive: true,
        category: { not: ETSY_CUSTOM_CATEGORY },
        OR: [{ planExpiresAt: null }, { planExpiresAt: { gt: now } }],
        nextRunAt: { lte: now },
      },
      select: { id: true, nextRunAt: true, intervalHours: true, plan: true, planPeriodStart: true }, take: 100,
    });
    for (const store of stores) {
      const quota = await etsyQuota(store);
      if (quota.remaining === 0) {
        await prisma.etsyStore.updateMany({ where: { id: store.id, nextRunAt: store.nextRunAt }, data: { nextRunAt: null } });
        continue;
      }
      const claimed = await prisma.etsyStore.updateMany({
        where: { id: store.id, nextRunAt: store.nextRunAt, automationActive: true, paymentStatus: "paid" },
        data: { nextRunAt: new Date(Date.now() + Math.max(1, store.intervalHours) * 3_600_000) },
      });
      if (claimed.count) await etsyProductionQueue.add("produce", { storeId: store.id });
    }
    return;
  }
  if (!job.data.storeId) throw new Error("storeId gerekli");
  try {
    const productId = await produceEtsyProduct(job.data.storeId, String(job.id));
    await prisma.etsyStore.update({ where: { id: job.data.storeId }, data: { lastRunAt: new Date() } });
    await job.log(`Etsy product created: ${productId}`);
  } catch (error) {
    // A failed image/API attempt must not strand the paid store until its next
    // long plan interval. Keep the cron gate intact and retry on the next
    // dispatch cycle after a cool-down.
    await prisma.etsyStore.updateMany({
      where: { id: job.data.storeId, paymentStatus: "paid", automationActive: true },
      data: { nextRunAt: new Date(Date.now() + FAILURE_RETRY_DELAY_MS) },
    });
    throw error;
  }
}

export function createEtsyProductionWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EtsyProductionJobData>("etsy-production", processJob, { connection, concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[etsy-production] ${job?.id}: ${err.message}`));
  worker.on("error", (err) => console.error("[etsy-production] worker error:", err));
  return worker;
}
