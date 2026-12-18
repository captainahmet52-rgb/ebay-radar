import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { etsyStoreView } from "@/lib/etsy/serialize";
import { ETSY_CURRENCIES, ETSY_CUSTOM_CATEGORY, isValidCatalogPair } from "@/lib/etsy-catalog";
import { suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";

const PatchStoreSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  category: z.string().min(1).optional(),
  sub_category: z.string().min(1).optional(),
  currency: z.enum(ETSY_CURRENCIES).optional(),
  status: z.enum(["active", "inactive"]).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: "Değişiklik yok" });

type RouteCtx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  const parsed = PatchStoreSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  try {
    const store = await prisma.etsyStore.findFirst({ where: { id, userId: session.user.id } });
    if (!store) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    const input = parsed.data;
    if (!isValidCatalogPair(input.category ?? store.category, input.sub_category ?? store.subCategory)) {
      return NextResponse.json({ error: "Geçersiz kategori/alt kategori seçimi" }, { status: 400 });
    }
    if ((input.category ?? store.category) === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
    const productChanged = (input.category !== undefined && input.category !== store.category) ||
      (input.sub_category !== undefined && input.sub_category !== store.subCategory);
    const resume = !productChanged && input.status === "active" && store.paymentStatus === "paid" &&
      (!store.planExpiresAt || store.planExpiresAt > new Date());
    if ((resume || (store.automationActive && !productChanged && input.currency)) && (input.category ?? store.category) !== ETSY_CUSTOM_CATEGORY) {
      const pricing = await prisma.etsyCatalogPrice.findUnique({ where: { category_subCategory: {
        category: input.category ?? store.category, subCategory: input.sub_category ?? store.subCategory,
      } } });
      if (!pricing?.active || !hasEtsyCatalogPrice(pricing, input.currency ?? store.currency)) return NextResponse.json({ error: "Önce kategori satış fiyatı tanımlanmalı" }, { status: 409 });
      if ((input.category ?? store.category) === "3D" && !pricing?.referenceImage) {
        return NextResponse.json({ error: "Önce bu 3D ürünün referans görseli yüklenmeli" }, { status: 409 });
      }
    }
    const updated = await prisma.etsyStore.update({
      where: { id },
      data: {
        name: input.name,
        category: input.category,
        subCategory: input.sub_category,
        currency: input.currency,
        status: input.status,
        imagePrompts: productChanged ? suggestEtsyImagePrompts(input.category ?? store.category, input.sub_category ?? store.subCategory, 10) : undefined,
        automationActive: productChanged || input.status === "inactive" ? false : resume ? true : undefined,
        nextRunAt: productChanged ? null : resume ? new Date() : undefined,
      },
    });
    return NextResponse.json({ store: etsyStoreView(updated) });
  } catch (err) {
    console.error("[etsy/stores PATCH]", err);
    return NextResponse.json({ error: "Mağaza güncellenemedi" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const store = await prisma.etsyStore.findFirst({ where: { id, userId: session.user.id }, select: { id: true, _count: { select: { products: true } } } });
    if (!store) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    if (store._count.products) return NextResponse.json({ error: "Önce bu mağazanın ürünlerini silmelisin" }, { status: 409 });
    await prisma.etsyStore.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[etsy/stores DELETE]", err);
    return NextResponse.json({ error: "Mağaza silinemedi" }, { status: 500 });
  }
}
