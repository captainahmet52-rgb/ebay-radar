import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { productTypeValues } from "@/lib/etsy/product-type-schema";

/** PATCH /api/admin/etsy/product-types/[id] — fiyat/ağırlık/ölçü/aktiflik güncelle. */
export const PATCH = requireAdmin(async (req, ctx) => {
  const { id } = await ctx.params;
  const parsed = productTypeValues.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Bilgiler eksik ya da hatalı." }, { status: 400 });
  }
  const res = await prisma.etsyProductType.updateMany({ where: { id }, data: parsed.data });
  if (res.count === 0) return NextResponse.json({ error: "Ürün türü bulunamadı." }, { status: 404 });
  const item = await prisma.etsyProductType.findUnique({ where: { id } });
  return NextResponse.json({ item });
});

/** DELETE /api/admin/etsy/product-types/[id] — türü sil. */
export const DELETE = requireAdmin(async (_req, ctx) => {
  const { id } = await ctx.params;
  const res = await prisma.etsyProductType.deleteMany({ where: { id } });
  if (res.count === 0) return NextResponse.json({ error: "Ürün türü bulunamadı." }, { status: 404 });
  return NextResponse.json({ ok: true });
});
