import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { EtsyImagePromptsSchema } from "@/lib/schemas/etsy-image-prompts";
import { ETSY_CUSTOM_CATEGORY, ETSY_MIXED_SUBCATEGORY } from "@/lib/etsy-catalog";

type RouteCtx = { params: Promise<{ id: string }> };

/** Mağaza sahibinin seçtiği fiziksel ürün türü için 5/10 görsel promptunu kaydet. */
export async function PUT(req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const parsed = EtsyImagePromptsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "validation", issues: parsed.error.issues }, { status: 400 });
  const { id } = await ctx.params;
  try {
    const store = await prisma.etsyStore.findFirst({
      where: { id, userId: session.user.id },
      select: { id: true, category: true, subCategory: true, extraImages: true },
    });
    if (!store) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    if (store.category === "Digital") return NextResponse.json({ error: "Dijital ürün üretimi henüz hazır değil" }, { status: 409 });
    if (store.category === ETSY_CUSTOM_CATEGORY) return NextResponse.json({ error: "Kendi Ürünlerim mağazasında promptlar fotoğraf yükleme akışında yönetilir" }, { status: 409 });
    if (store.subCategory === ETSY_MIXED_SUBCATEGORY) return NextResponse.json({ error: "Karışık üretimde görsel tarifleri her ürüne göre otomatik hazırlanır" }, { status: 409 });
    if (store.extraImages && parsed.data.prompts.length !== 10) {
      return NextResponse.json({ error: "10 görsel paketinde 10 prompt gerekli" }, { status: 409 });
    }
    const updated = await prisma.etsyStore.update({
      where: { id: store.id },
      data: { imagePrompts: parsed.data.prompts },
      select: { imagePrompts: true },
    });
    return NextResponse.json({ data: { prompts: updated.imagePrompts } });
  } catch (error) {
    console.error("[etsy/stores/image-prompts PUT]", error);
    return NextResponse.json({ error: "Görsel promptları kaydedilemedi" }, { status: 500 });
  }
}
