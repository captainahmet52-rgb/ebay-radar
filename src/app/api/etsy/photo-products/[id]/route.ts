import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { isPhotoProductConfigured, resetPhotoProduct } from "@/lib/etsy/photo-product";
import { enqueuePhotoProduct } from "@/lib/queues";

/** POST /api/etsy/photo-products/[id] — başarısız ürünü yeniden dener. */
export const POST = requireAuth(async (_req, { userId, params }) => {
  if (!isPhotoProductConfigured()) {
    return NextResponse.json({ error: "AI görsel/metin servisi henüz açılmadı" }, { status: 503 });
  }
  const { id } = await params;
  if (!(await resetPhotoProduct(id, userId))) {
    return NextResponse.json({ error: "Yalnız başarısız ürün yeniden denenebilir" }, { status: 409 });
  }
  await enqueuePhotoProduct(id);
  return NextResponse.json({ ok: true });
});
