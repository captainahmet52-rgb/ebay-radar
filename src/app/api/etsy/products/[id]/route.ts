import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { etsyProductView } from "@/lib/etsy/serialize";
import { isUploadInFlight, isUploadStale } from "@/lib/etsy/upload-stale";

const PatchSchema = z.object({ action: z.enum(["requeue", "cancel"]) });
type RouteCtx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  try {
    const product = await prisma.etsyProduct.findFirst({ where: { id, userId: session.user.id, status: { not: "archived" } } });
    if (!product) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
    if (product.uploadStatus === "uploaded") return NextResponse.json({ error: "Yüklenmiş ürün değiştirilemez" }, { status: 409 });
    if (isUploadInFlight(product.uploadStatus) && !isUploadStale(product.uploadStatus, product.updatedAt)) {
      return NextResponse.json({ error: "Ürün şu anda eklentide işleniyor" }, { status: 409 });
    }
    const updated = await prisma.etsyProduct.update({
      // Okuma ile yazma arasında eklenti sonuç bildirdiyse üzerine yazma.
      where: { id, userId: session.user.id, uploadStatus: product.uploadStatus },
      data: {
        uploadStatus: parsed.data.action === "requeue" ? "waiting" : "cancelled",
        status: parsed.data.action === "requeue" ? "pending" : product.status,
      },
    });
    return NextResponse.json({ product: etsyProductView(updated) });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return NextResponse.json({ error: "Ürün durumu az önce değişti, sayfayı yenile" }, { status: 409 });
    }
    console.error("[etsy/products PATCH]", err);
    return NextResponse.json({ error: "Ürün güncellenemedi" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const product = await prisma.etsyProduct.findFirst({ where: { id, userId: session.user.id, status: { not: "archived" } } });
    if (!product) return NextResponse.json({ error: "Ürün bulunamadı" }, { status: 404 });
    if (isUploadInFlight(product.uploadStatus) && !isUploadStale(product.uploadStatus, product.updatedAt)) {
      return NextResponse.json({ error: "Ürün şu anda yükleniyor, biraz sonra dene" }, { status: 409 });
    }
    await prisma.etsyProduct.update({
      where: { id, userId: session.user.id },
      data: {
        status: "archived",
        ...(product.uploadStatus === "waiting" ? { uploadStatus: "cancelled" } : {}),
      },
    });
    return NextResponse.json({ ok: true, ...(product.uploadStatus === "uploaded" ? { archived: true } : {}) });
  } catch (err) {
    console.error("[etsy/products DELETE]", err);
    return NextResponse.json({ error: "Ürün silinemedi" }, { status: 500 });
  }
}
