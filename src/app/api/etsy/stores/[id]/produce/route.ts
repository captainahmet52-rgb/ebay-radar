import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { rateLimitAsync } from "@/lib/rate-limit";
import { etsyProductionQueue } from "@/lib/queues";
import { etsyQuota } from "@/lib/etsy/quota";
import { hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";
import { ETSY_MIXED_SUBCATEGORY } from "@/lib/etsy-catalog";

type RouteCtx = { params: Promise<{ id: string }> };

export async function POST(_req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  const store = await prisma.etsyStore.findFirst({ where: { id, userId: session.user.id } });
  if (!store) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
  if (store.category === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
  if (store.paymentStatus !== "paid" || store.status !== "active" || (store.planExpiresAt && store.planExpiresAt < new Date())) {
    return NextResponse.json({ error: "Aktif paket gerekli" }, { status: 403 });
  }
  const catalog = store.subCategory === ETSY_MIXED_SUBCATEGORY ? null : await prisma.etsyCatalogPrice.findUnique({
    where: { category_subCategory: { category: store.category, subCategory: store.subCategory } },
  });
  if (store.subCategory !== ETSY_MIXED_SUBCATEGORY && (!catalog?.active || !hasEtsyCatalogPrice(catalog, store.currency))) return NextResponse.json({ error: "Bu ürün türünün satış fiyatı henüz hazır değil" }, { status: 409 });
  if (store.subCategory !== ETSY_MIXED_SUBCATEGORY && store.category === "3D" && !catalog?.referenceImage) return NextResponse.json({ error: "Bu 3D ürün için referans görseli henüz hazır değil" }, { status: 409 });
  // A paid store is always eligible. Repair legacy rows that were paid while
  // the old manual automation toggle was still off.
  if (!store.automationActive) {
    await prisma.etsyStore.updateMany({
      where: { id: store.id, userId: session.user.id, paymentStatus: "paid" },
      data: { automationActive: true, nextRunAt: new Date() },
    });
  }
  const quota = await etsyQuota(store);
  if (quota.remaining === 0) return NextResponse.json({ error: "Bu ayki Etsy ürün hakkı doldu" }, { status: 429 });
  const limit = await rateLimitAsync(`etsy-produce:${id}`, 1, 60 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Bir saat sonra tekrar deneyebilirsin" }, { status: 429 });
  try {
    const job = await etsyProductionQueue.add("produce", { storeId: id });
    return NextResponse.json({ queued: true, jobId: job.id }, { status: 202 });
  } catch (err) {
    console.error("[etsy/stores/produce]", err);
    return NextResponse.json({ error: "Üretim sıraya alınamadı" }, { status: 500 });
  }
}
