import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { etsyProductView } from "@/lib/etsy/serialize";

const PatchSchema = z.object({ action: z.enum(["requeue", "cancel"]) });
type RouteCtx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    const product = await prisma.etsyProduct.findFirst({ where: { id, userId: session.user.id } });
    if (!product) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
    if (product.uploadStatus === "uploaded") return NextResponse.json({ error: "Yüklenmiş ürün değiştirilemez" }, { status: 409 });
    if (product.uploadStatus === "processing" || product.uploadStatus === "uploading") {
      return NextResponse.json({ error: "Ürün şu anda eklentide işleniyor" }, { status: 409 });
    }
    const updated = await prisma.etsyProduct.update({
      where: { id },
      data: {
        uploadStatus: parsed.data.action === "requeue" ? "waiting" : "cancelled",
        status: parsed.data.action === "requeue" ? "pending" : product.status,
      },
    });
    return NextResponse.json({ product: etsyProductView(updated) });
  } catch (err) {
    console.error("[etsy/products PATCH]", err);
    return NextResponse.json({ error: "Ürün güncellenemedi" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const product = await prisma.etsyProduct.findFirst({ where: { id, userId: session.user.id } });
    if (!product) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
    if (product.uploadStatus === "uploaded") return NextResponse.json({ error: "Önce Etsy'den kaldır" }, { status: 409 });
    await prisma.etsyProduct.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[etsy/products DELETE]", err);
    return NextResponse.json({ error: "Ürün silinemedi" }, { status: 500 });
  }
}
