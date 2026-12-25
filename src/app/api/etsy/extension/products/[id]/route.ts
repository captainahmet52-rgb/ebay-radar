import { NextResponse } from "next/server";
import { z } from "zod";
import { extensionGate } from "@/lib/etsy/extension-route";
import { prisma } from "@/lib/prisma";

const StatusSchema = z.object({
  clientId: z.string().min(1),
  status: z.enum(["waiting", "uploaded", "failed"]),
  listingId: z.string().max(100).optional(),
});
type RouteCtx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: RouteCtx) {
  const parsed = StatusSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const store = await extensionGate(req, parsed.data.clientId, "etsy-ext-product-status", 120);
  if (store instanceof NextResponse) return store;
  const { id } = await ctx.params;
  try {
    // "uploaded" geç gelse de (satıcı tekrar dene/iptal dedikten sonra) kaydedilir: ilan Etsy'de var, yeniden yüklenmesin.
    const from = parsed.data.status === "uploaded" ? ["processing", "waiting", "cancelled"] : ["processing"];
    const updated = await prisma.etsyProduct.updateMany({
      where: { id, storeId: store.id, status: { not: "archived" }, uploadStatus: { in: from } },
      data: {
        uploadStatus: parsed.data.status,
        status: parsed.data.status === "failed" ? "error" : parsed.data.status === "uploaded" ? "active" : "pending",
        etsyListingId: parsed.data.status === "uploaded" ? parsed.data.listingId : undefined,
      },
    });
    if (!updated.count) {
      // Geç kalan sonuca hata dönülürse eklenti o üründe takılıp yeni ürün almaz; yok sayıldığını bildir.
      const exists = await prisma.etsyProduct.findFirst({ where: { id, storeId: store.id }, select: { id: true } });
      if (!exists) return NextResponse.json({ error: "İşlenen ürün bulunamadı" }, { status: 404 });
      return NextResponse.json({ ok: true, ignored: true });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[etsy/extension/products PATCH]", err);
    return NextResponse.json({ error: "Ürün güncellenemedi" }, { status: 500 });
  }
}
