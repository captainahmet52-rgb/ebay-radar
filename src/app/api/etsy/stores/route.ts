import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { etsyStoreView } from "@/lib/etsy/serialize";
import { ETSY_CURRENCIES, ETSY_MIXED_SUBCATEGORY, isValidCatalogPair } from "@/lib/etsy-catalog";
import { ETSY_PLANS } from "@/lib/etsy/plans";
import { suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { isValidTypeList } from "@/lib/etsy/store-selection";

const CreateStoreSchema = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.string().min(1),
  sub_category: z.string().min(1),
  product_types: z.array(z.string().min(1)).max(200).optional(),
  currency: z.enum(ETSY_CURRENCIES),
});

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const parsed = CreateStoreSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Geçersiz istek" }, { status: 400 });
  const input = parsed.data;
  const productTypes = [...new Set(input.product_types ?? [])];
  if (!isValidTypeList(input.category, productTypes)) return NextResponse.json({ error: "Geçersiz ürün seçimi" }, { status: 400 });
  if (!isValidCatalogPair(input.category, input.sub_category)) {
    return NextResponse.json({ error: "Geçersiz kategori/alt kategori seçimi" }, { status: 400 });
  }
  if (input.category === "Digital") return NextResponse.json({ error: "Dijital ürün otomasyonu henüz hazır değil" }, { status: 409 });
  try {
    const store = await prisma.etsyStore.create({
      data: {
        userId: session.user.id,
        name: input.name,
        category: input.category,
        subCategory: input.sub_category,
        productTypes: input.sub_category === ETSY_MIXED_SUBCATEGORY ? productTypes : [],
        currency: input.currency,
        clientId: `etsy_${randomBytes(12).toString("hex")}`,
        plan: ETSY_PLANS.atolye.id,
        intervalHours: ETSY_PLANS.atolye.intervalHours,
        imagePrompts: input.sub_category === ETSY_MIXED_SUBCATEGORY ? [] : suggestEtsyImagePrompts(input.category, input.sub_category, 10),
      },
    });
    return NextResponse.json({ store: etsyStoreView(store) }, { status: 201 });
  } catch (err) {
    console.error("[etsy/stores POST]", err);
    return NextResponse.json({ error: "Mağaza eklenemedi" }, { status: 500 });
  }
}
