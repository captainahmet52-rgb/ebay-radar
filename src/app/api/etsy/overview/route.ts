import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { etsyOrderView, etsyProductView, etsyStoreView } from "@/lib/etsy/serialize";
import type { EtsyOverview } from "@/types/etsyflow";
import { etsyQuota } from "@/lib/etsy/quota";

/** The Etsy panel reads exclusively from the application's PostgreSQL database. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { etsyProfileId: true },
    });
    const [stores, products, orders, totalProducts, waitingProducts, uploadedProducts, failedProducts, totalOrders] = await Promise.all([
      prisma.etsyStore.findMany({ where: { userId: session.user.id }, orderBy: { createdAt: "desc" } }),
      prisma.etsyProduct.findMany({ where: { userId: session.user.id, status: { not: "archived" } }, orderBy: { createdAt: "desc" }, take: 100 }),
      user?.etsyProfileId
        ? prisma.etsyShopOrder.findMany({ where: { etsyProfileId: user.etsyProfileId }, orderBy: { createdAt: "desc" }, take: 100 })
        : Promise.resolve([]),
      prisma.etsyProduct.count({ where: { userId: session.user.id, status: { not: "archived" } } }),
      prisma.etsyProduct.count({ where: { userId: session.user.id, status: { notIn: ["error", "archived"] }, uploadStatus: "waiting" } }),
      prisma.etsyProduct.count({ where: { userId: session.user.id, status: { not: "archived" }, uploadStatus: "uploaded" } }),
      prisma.etsyProduct.count({ where: { userId: session.user.id, AND: [{ status: "error" }, { status: { not: "archived" } }] } }),
      user?.etsyProfileId
        ? prisma.etsyShopOrder.count({ where: { etsyProfileId: user.etsyProfileId } })
        : Promise.resolve(0),
    ]);

    const overview: EtsyOverview = {
      linked: true,
      summary: { totalProducts, waitingProducts, uploadedProducts, failedProducts, totalOrders },
      stores: await Promise.all(stores.map(async (store) => ({ ...etsyStoreView(store), quota: await etsyQuota(store) }))),
      products: products.map(etsyProductView),
      orders: orders.map(etsyOrderView),
    };
    return NextResponse.json(overview);
  } catch (err) {
    console.error("[etsy/overview]", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: "Etsy verileri alınamadı" }, { status: 500 });
  }
}
