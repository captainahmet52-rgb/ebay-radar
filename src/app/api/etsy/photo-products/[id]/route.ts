import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isPhotoProductConfigured, resetPhotoProduct } from "@/lib/etsy/photo-product";
import { enqueuePhotoProduct } from "@/lib/queues";

type RouteCtx = { params: Promise<{ id: string }> };

/** POST /api/etsy/photo-products/[id] — başarısız ürünü yeniden dener. */
export async function POST(_req: Request, ctx: RouteCtx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  if (!isPhotoProductConfigured()) {
    return NextResponse.json({ error: "AI görsel/metin servisi henüz açılmadı" }, { status: 503 });
  }
  const { id } = await ctx.params;
  if (!(await resetPhotoProduct(id, session.user.id))) {
    return NextResponse.json({ error: "Yalnız başarısız ürün yeniden denenebilir" }, { status: 409 });
  }
  await enqueuePhotoProduct(id);
  return NextResponse.json({ ok: true });
}
