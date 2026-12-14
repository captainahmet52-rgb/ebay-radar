// Mağaza yeniden bağlanınca, bağlantı kopukken "pending_publish"te takılan ilanları yayın hattına
// (poll-product → publish-listing) geri atar. Ölçek güvenli: sayfalı okuma + parçalı addBulk.
import { prisma } from "@/lib/prisma";
import { pollProductQueue } from "@/lib/queues";
import { DB_CHUNK, QUEUE_CHUNK, chunk } from "@/lib/batch";

const STAGGER_MS = 1500;

/** @returns kuyruğa atılan ürün sayısı */
export async function requeuePendingListings(ebayAccountId: string): Promise<number> {
  const stamp = Date.now();
  const seen = new Set<string>();
  let queued = 0;
  let cursor: string | undefined;

  for (;;) {
    const rows = await prisma.listing.findMany({
      where: { ebayAccountId, publishStage: "pending_publish", ebayListingId: null, status: "active" },
      orderBy: { id: "asc" },
      take: DB_CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, productId: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].id;

    // poll-product ürün bazlıdır (o ürünün yayınlanmamış tüm ilanlarını yayına verir) → ürünü bir kez ekle
    const productIds: string[] = [];
    for (const r of rows) {
      if (seen.has(r.productId)) continue;
      seen.add(r.productId);
      productIds.push(r.productId);
    }

    const jobs = productIds.map((productId, i) => ({
      name: "poll-product" as const,
      data: { productId },
      opts: { delay: (queued + i) * STAGGER_MS, jobId: `reauth-poll-${ebayAccountId}-${productId}-${stamp}` },
    }));
    for (const part of chunk(jobs, QUEUE_CHUNK)) {
      if (part.length > 0) await pollProductQueue.addBulk(part);
    }
    queued += productIds.length;
    if (rows.length < DB_CHUNK) break;
  }
  return queued;
}
