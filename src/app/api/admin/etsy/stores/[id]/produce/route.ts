import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { etsyProductionQueue } from "@/lib/queues";
import { etsyQuota } from "@/lib/etsy/quota";
import { ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY } from "@/lib/etsy-catalog";
import { hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";

export const POST = requireAdmin(async (_req, ctx) => {
  const { id } = await ctx.params;
  try {
    const store = await prisma.etsyStore.findUnique({ where: { id } });
    if (!store) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    if (store.category === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
    if (store.category === ETSY_CUSTOM_CATEGORY) return NextResponse.json({ error: "Kendi Ürünlerim mağazasında üretim fotoğraf yükleme kuyruğundan yapılır" }, { status: 409 });
    if (store.paymentStatus !== "paid" || store.status !== "active" || (store.planExpiresAt && store.planExpiresAt <= new Date())) {
      return NextResponse.json({ error: "Aktif ödeme paketi gerekli" }, { status: 403 });
    }
    if (store.subCategory !== ETSY_MIXED_SUBCATEGORY) {
      const catalog = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: { category: store.category, subCategory: store.subCategory } } });
      if (!catalog?.active || !hasEtsyCatalogPrice(catalog, store.currency)) return NextResponse.json({ error: "Bu ürün türünün satış fiyatı hazır değil" }, { status: 409 });
      if (store.category === "3D" && !catalog.referenceImage) return NextResponse.json({ error: "Bu 3D ürünün referans görseli hazır değil" }, { status: 409 });
    }
    const quota = await etsyQuota(store);
    if (quota.remaining === 0) return NextResponse.json({ error: "Bu paketin ürün hakkı doldu" }, { status: 429 });
    const job = await etsyProductionQueue.add("produce", { storeId: store.id });
    return NextResponse.json({ data: { queued: true, jobId: job.id } }, { status: 202 });
  } catch (error) {
    console.error("[admin/etsy/stores/produce POST]", error);
    return NextResponse.json({ error: "Üretim kuyruğa alınamadı" }, { status: 500 });
  }
});
