// etsy-photo-product worker — fotoğraftan Etsy ürününü bir adım ilerletir
// (AI metin → 3 ortam görseli → EtsyFlow'a "waiting"). Görseller hazır değilse
// aynı iş STEP_DELAY_MS sonra yeniden kuyruğa girer; her ürün için tek zincir.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { advancePhotoProduct } from "@/lib/etsy/photo-product";
import { prisma } from "@/lib/prisma";
import { enqueuePhotoProduct, type EtsyPhotoProductJobData } from "@/lib/queues";

const STEP_DELAY_MS = 60_000;

async function processPhotoProduct(job: Job<EtsyPhotoProductJobData>): Promise<void> {
  try {
    const scheduled = await prisma.etsyPhotoProduct.findUnique({ where: { id: job.data.id }, select: { status: true, scheduledAt: true } });
    if (!scheduled || scheduled.status !== "processing") return;
    const waitMs = (scheduled.scheduledAt?.getTime() ?? 0) - Date.now();
    if (waitMs > 0) {
      await enqueuePhotoProduct(job.data.id, waitMs);
      return;
    }
    const result = await advancePhotoProduct(job.data.id);
    await job.log(`etsy-photo ${job.data.id}: ${result}`);
    if (result === "pending") await enqueuePhotoProduct(job.data.id, STEP_DELAY_MS);
  } catch (err) {
    // Son deneme de patladıysa ürün "işleniyor"da asılı kalmasın — kullanıcı tekrar deneyebilsin
    if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
      const msg = err instanceof Error ? err.message : String(err);
      await prisma.etsyPhotoProduct
        .updateMany({ where: { id: job.data.id, status: "processing" }, data: { status: "failed", error: msg.slice(0, 500) } })
        .catch(() => {});
    }
    throw err;
  }
}

export function createEtsyPhotoProductWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<EtsyPhotoProductJobData>("etsy-photo-product", processPhotoProduct, {
    connection,
    concurrency: 3,
  });
  worker.on("failed", (job, err) =>
    console.error(`[etsy-photo-product] ✗ ${job?.id} | ${job?.data.id} | ${err.message}`)
  );
  worker.on("error", (err) => console.error("[etsy-photo-product] worker hatası:", err));
  return worker;
}
