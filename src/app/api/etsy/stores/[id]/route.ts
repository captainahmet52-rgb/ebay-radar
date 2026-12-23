import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { etsyStoreView } from "@/lib/etsy/serialize";
import { ETSY_CURRENCIES, ETSY_MIXED_SUBCATEGORY, isValidCatalogPair } from "@/lib/etsy-catalog";
import { suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { selectionProblem } from "@/lib/etsy/eligible-types";
import { isValidTypeList } from "@/lib/etsy/store-selection";

const PatchStoreSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  category: z.string().min(1).optional(),
  sub_category: z.string().min(1).optional(),
  product_types: z.array(z.string().min(1)).max(200).optional(),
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
    const category = input.category ?? store.category;
    const subCategory = input.sub_category ?? store.subCategory;
    const currency = input.currency ?? store.currency;
    if (!isValidCatalogPair(category, subCategory)) {
      return NextResponse.json({ error: "Geçersiz kategori/alt kategori seçimi" }, { status: 400 });
    }
    if (category === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
    const mixed = subCategory === ETSY_MIXED_SUBCATEGORY;
    const productTypes = mixed ? [...new Set(input.product_types ?? (category === store.category ? store.productTypes : []))] : [];
    if (input.product_types && !isValidTypeList(category, input.product_types)) return NextResponse.json({ error: "Geçersiz ürün seçimi" }, { status: 400 });

    const productChanged = category !== store.category || subCategory !== store.subCategory ||
      productTypes.length !== store.productTypes.length || productTypes.some((type) => !store.productTypes.includes(type));
    const canProduce = store.paymentStatus === "paid" && (!store.planExpiresAt || store.planExpiresAt > new Date()) &&
      (input.status ?? store.status) === "active";
    const resume = !productChanged && input.status === "active" && canProduce;
    if (productChanged || resume || (store.automationActive && input.currency)) {
      const problem = await selectionProblem({ category, subCategory, productTypes, currency });
      if (problem) return NextResponse.json({ error: problem }, { status: 409 });
    }
    // Ürün değişince ödenmiş mağazanın otomatik üretimi durmaz; sıradaki üretim saati korunur.
    const automation = input.status === "inactive" ? { automationActive: false }
      : productChanged ? { automationActive: canProduce, nextRunAt: canProduce ? store.nextRunAt ?? new Date() : null }
      : resume ? { automationActive: true, nextRunAt: new Date() }
      : {};
    const updated = await prisma.etsyStore.update({
      where: { id },
      data: {
        name: input.name,
        category: input.category,
        subCategory: input.sub_category,
        currency: input.currency,
        status: input.status,
        // Eski görsel tarifleri eski ürünü anlatır; karışıkta her ürünün tarifi üretim anında hazırlanır.
        ...(productChanged ? { productTypes, imagePrompts: mixed ? [] : suggestEtsyImagePrompts(category, subCategory, 10) } : {}),
        ...automation,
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
