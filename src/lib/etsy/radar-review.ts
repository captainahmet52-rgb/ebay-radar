// AliExpress ürün yorumları: sunucu ürünü sıraya koyar ve sonucu saklar; ürün sayfasını yalnız eklenti okur.
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const SOURCE = "aliexpress";
const FRESH_MS = 7 * 86_400_000;

export const reviewProductIdSchema = z.string().regex(/^\d{6,20}$/);
const count = z.number().int().min(0).max(2_000_000_000).nullable();
export const reviewResultSchema = z.union([
  z.object({ type: z.literal("review"), productId: reviewProductIdSchema, failed: z.literal(true) }),
  z.object({
    type: z.literal("review"), productId: reviewProductIdSchema,
    rating: z.number().min(0).max(5).nullable(), reviewCount: count, photoReviewCount: count,
  }),
]);

export type QueueReviewsResult = { ok: true; queued: number } | { ok: false; error: string; status: number };

export async function queueReviews(userId: string, researchId: string, productIds: string[]): Promise<QueueReviewsResult> {
  const research = await prisma.etsyRadarResearch.findFirst({ where: { id: researchId, userId }, select: { source: true } });
  if (!research) return { ok: false, error: "Araştırma bulunamadı", status: 404 };
  if (research.source !== SOURCE) return { ok: false, error: "Yorumlar şimdilik yalnız AliExpress ürünleri için okunuyor", status: 422 };
  const items = await prisma.etsyRadarMatchItem.findMany({
    where: { productId: { in: productIds }, match: { researchId } }, distinct: ["productId"], select: { productId: true },
  });
  if (!items.length) return { ok: false, error: "Ürün bulunamadı", status: 404 };

  const ids = items.map((item) => item.productId);
  const asked = { source: SOURCE, productId: { in: ids } };
  await prisma.etsyRadarReview.createMany({ data: ids.map((productId) => ({ source: SOURCE, productId })), skipDuplicates: true });
  await prisma.etsyRadarReview.updateMany({
    where: { ...asked, OR: [{ status: "failed" }, { status: "done", finishedAt: { lt: new Date(Date.now() - FRESH_MS) } }] },
    data: { status: "pending", requestedAt: new Date(), finishedAt: null },
  });
  return { ok: true, queued: await prisma.etsyRadarReview.count({ where: { ...asked, status: "pending" } }) };
}

export function pendingReviews() {
  return prisma.etsyRadarReview.findMany({
    where: { source: SOURCE, status: "pending" }, orderBy: { requestedAt: "asc" }, take: 5, select: { productId: true },
  });
}

/** Yalnız sıradaki satırı günceller; eklentiden gelen bilinmeyen ürün için satır açılmaz. */
export async function saveReview(input: z.infer<typeof reviewResultSchema>) {
  const result = "failed" in input
    ? { status: "failed" }
    : { status: "done", rating: input.rating, reviewCount: input.reviewCount, photoReviewCount: input.photoReviewCount };
  const { count: saved } = await prisma.etsyRadarReview.updateMany({
    where: { source: SOURCE, productId: input.productId }, data: { ...result, finishedAt: new Date() },
  });
  return saved;
}
