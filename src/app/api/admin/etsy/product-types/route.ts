import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { productTypeCreate } from "@/lib/etsy/product-type-schema";

/** GET /api/admin/etsy/product-types — tüm ürün türleri. */
export const GET = requireAdmin(async () => {
  const items = await prisma.etsyProductType.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: 1000,
  });
  return NextResponse.json({ items });
});

/** POST /api/admin/etsy/product-types — yeni tür (kategori + ad tekil). */
export const POST = requireAdmin(async (req) => {
  const parsed = productTypeCreate.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Bilgiler eksik ya da hatalı." }, { status: 400 });
  }
  try {
    const item = await prisma.etsyProductType.create({ data: parsed.data });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      return NextResponse.json({ error: "Bu kategoride bu isimde bir ürün türü zaten var." }, { status: 409 });
    }
    console.error("[admin/etsy/product-types POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
