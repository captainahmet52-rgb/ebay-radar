import { prisma } from "@/lib/prisma";
import { etsyPlan } from "@/lib/etsy/plans";

/** Mağazanın ücretli dönemi içindeki toplam üretim: katalog + fotoğraf. */
export async function etsyQuota(store: { id: string; plan: string; planPeriodStart: Date | null }) {
  const plan = etsyPlan(store.plan);
  if (!plan) return { used: 0, limit: 0, remaining: 0 };
  const since = store.planPeriodStart ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [products, pendingPhotos] = await Promise.all([
    prisma.etsyProduct.count({ where: { storeId: store.id, createdAt: { gte: since } } }),
    prisma.etsyPhotoProduct.count({ where: {
      etsyStoreId: store.id, startedAt: { gte: since }, etsyProductId: null, status: "processing",
    } }),
  ]);
  const used = products + pendingPhotos;
  return { used, limit: plan.productLimit, remaining: Math.max(0, plan.productLimit - used) };
}
