import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { etsyPlan } from "@/lib/etsy/plans";
import { EtsyStorePlanSchema } from "@/lib/schemas/etsy-plan";
import { resolveEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY } from "@/lib/etsy-catalog";
import { hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";
import { eligibleTypesWhere } from "@/lib/etsy/eligible-types";

export const PATCH = requireAdmin(async (req, ctx) => {
  const parsed = EtsyStorePlanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
  const { id } = await ctx.params;
  try {
    const current = await prisma.etsyStore.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    const plan = etsyPlan(parsed.data.plan);
    if (!plan) return NextResponse.json({ error: "Geçersiz Etsy paketi" }, { status: 400 });
    const now = new Date();
    const newPeriod = parsed.data.paymentStatus === "paid" &&
      (current.paymentStatus !== "paid" || !current.planPeriodStart || !current.planExpiresAt || current.planExpiresAt <= now);
    const expiresAt = parsed.data.paymentStatus !== "paid" ? null
      : parsed.data.planExpiresAt !== undefined ? (parsed.data.planExpiresAt ? new Date(parsed.data.planExpiresAt) : null)
      : newPeriod ? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) : current.planExpiresAt;
    if (parsed.data.paymentStatus === "paid" && (!expiresAt || expiresAt <= now)) {
      return NextResponse.json({ error: "Geçerli 30 günlük paket bitiş tarihi gerekli" }, { status: 400 });
    }
    // Payment is the single source of truth for production. The legacy
    // automationActive field is accepted for old admin clients, but it is not
    // allowed to keep a paid store stopped (or an unpaid store running).
    if (parsed.data.paymentStatus === "paid") {
      if (current.category === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
      if (current.category === ETSY_CUSTOM_CATEGORY) {
        // Kendi Ürünlerim mağazaları fotoğraf kuyruğundan üretir; katalog fiyatı gerekmez.
      } else if (current.subCategory === ETSY_MIXED_SUBCATEGORY) {
        const ready = await prisma.etsyCatalogPrice.count({ where: eligibleTypesWhere({ category: current.category, productTypes: current.productTypes, currency: current.currency }) });
        if (!ready) return NextResponse.json({ error: "Karışık üretim için en az bir fiyatı ve referans görseli hazır ürün gerekli" }, { status: 409 });
      } else {
        const pricing = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: { category: current.category, subCategory: current.subCategory } } });
        if (!pricing?.active || !hasEtsyCatalogPrice(pricing, current.currency)) return NextResponse.json({ error: "Önce bu kategori için satış fiyatı gir" }, { status: 409 });
        if (current.category === "3D" && !pricing.referenceImage) return NextResponse.json({ error: "Önce bu 3D ürünün referans görselini yükle" }, { status: 409 });
      }
    }
    const store = await prisma.etsyStore.update({
      where: { id },
      data: {
        paymentStatus: parsed.data.paymentStatus,
        plan: parsed.data.plan,
        extraImages: parsed.data.extraImages,
        imagePrompts: current.category === "Digital" ? current.imagePrompts : current.subCategory === ETSY_MIXED_SUBCATEGORY ? [] : resolveEtsyImagePrompts(current.category, current.subCategory, current.imagePrompts, 10),
        planPeriodStart: parsed.data.paymentStatus === "paid" ? (newPeriod ? now : current.planPeriodStart) : null,
        planExpiresAt: expiresAt,
        intervalHours: plan.intervalHours,
        automationActive: parsed.data.paymentStatus === "paid",
        nextRunAt: parsed.data.paymentStatus === "paid" ? new Date() : null,
      },
      select: { id: true, paymentStatus: true, plan: true, extraImages: true, planExpiresAt: true, automationActive: true, nextRunAt: true },
    });
    return NextResponse.json({ store });
  } catch (err) {
    console.error("[admin/etsy/stores PATCH]", err);
    return NextResponse.json({ error: "Mağaza güncellenemedi" }, { status: 500 });
  }
});
