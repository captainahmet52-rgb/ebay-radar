// eBay limiti yükselince limit yüzünden duran yayın hattını yeniden başlatır.
import { prisma } from "@/lib/prisma";
import { publishListingQueue } from "@/lib/queues";
import { requeuePendingListings } from "@/lib/ebay/reauth-requeue";
import { DB_CONCURRENCY, QUEUE_CHUNK, runBatched } from "@/lib/batch";

/** Ay sonuna ertelenmiş yayın işleri poll beklemeden çalışsın; promote işi taşır, kopyalamaz. */
async function promoteLimitDeferred(ebayAccountId: string): Promise<void> {
  const jobs = [];
  for (let start = 0; ; start += QUEUE_CHUNK) {
    const part = await publishListingQueue.getDelayed(start, start + QUEUE_CHUNK - 1);
    jobs.push(...part.filter((j) => j.data.ebayAccountId === ebayAccountId && String(j.id).includes("-limit-")));
    if (part.length < QUEUE_CHUNK) break;
  }
  await runBatched(jobs, DB_CONCURRENCY, (j) => j.promote().catch(() => {}));
}

/** @returns mağaza limit yüzünden duruyordu ve açıldı mı */
export async function resumeAfterLimitRaise(ebayAccountId: string): Promise<boolean> {
  const { count } = await prisma.ebayAccount.updateMany({
    where: { id: ebayAccountId, limitPausedUntil: { gt: new Date() } },
    data: { limitPausedUntil: null },
  });
  if (count === 0) return false;
  try {
    await promoteLimitDeferred(ebayAccountId);
    await requeuePendingListings(ebayAccountId);
  } catch (err) {
    // Ertelenen işler kuyrukta kalır; limit bitince yine çalışır
    console.error("[limit-resume] kuyruk güncellenemedi:", err instanceof Error ? err.message : err);
  }
  return true;
}
