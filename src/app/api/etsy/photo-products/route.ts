import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOrCreateEtsyProfileId } from "@/lib/etsy/identity";
import { createPhotoProduct, isPhotoProductConfigured } from "@/lib/etsy/photo-product";
import { DAILY_PHOTO_PRODUCT_LIMIT, NOTE_MAX, PHOTO_MAX_BYTES } from "@/lib/etsy/photo-core";
import { enqueuePhotoProduct } from "@/lib/queues";

const PRICE_MAX = 100_000;
const LIST_LIMIT = 30;

/** GET /api/etsy/photo-products — kullanıcının son fotoğraftan ürünleri. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });

  const items = await prisma.etsyPhotoProduct.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: "desc" },
    take: LIST_LIMIT,
    select: {
      id: true,
      etsyStoreId: true,
      price: true,
      currency: true,
      originalUrl: true,
      sceneUrls: true,
      sceneJobs: true,
      scheduledAt: true,
      status: true,
      title: true,
      tags: true,
      error: true,
      createdAt: true,
    },
  });
  return NextResponse.json({
    configured: isPhotoProductConfigured(),
    items: items.map(({ sceneJobs, ...rest }) => ({
      ...rest,
      scenesDone: Array.isArray(sceneJobs)
        ? sceneJobs.filter((j) => (j as { status?: string })?.status === "done").length
        : 0,
      scenesTotal: Array.isArray(sceneJobs) ? sceneJobs.length : 0,
    })),
  });
}

/** POST /api/etsy/photo-products — multipart: photo, storeId, price, note? */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id || !session.user.email) {
    return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  }
  if (!isPhotoProductConfigured()) {
    return NextResponse.json(
      { error: "AI görsel/metin servisi henüz açılmadı (yönetici anahtarları girmeli)" },
      { status: 503 }
    );
  }

  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > PHOTO_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Fotoğraf en fazla 5 MB olabilir" }, { status: 413 });
  }
  const form = await req.formData().catch(() => null);
  const photo = form?.get("photo");
  const storeId = String(form?.get("storeId") ?? "").trim();
  const price = Number(String(form?.get("price") ?? "").replace(",", "."));
  const noteRaw = String(form?.get("note") ?? "").trim();

  if (!(photo instanceof File)) return NextResponse.json({ error: "Fotoğraf seç" }, { status: 400 });
  if (!/^[0-9a-f-]{36}$/i.test(storeId)) return NextResponse.json({ error: "Mağaza seç" }, { status: 400 });
  if (!Number.isFinite(price) || price <= 0 || price > PRICE_MAX) {
    return NextResponse.json({ error: "Geçerli bir fiyat gir" }, { status: 400 });
  }
  if (noteRaw.length > NOTE_MAX) {
    return NextResponse.json({ error: `Not en fazla ${NOTE_MAX} karakter olabilir` }, { status: 400 });
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const today = await prisma.etsyPhotoProduct.count({ where: { userId: session.user.id, createdAt: { gte: since } } });
  if (today >= DAILY_PHOTO_PRODUCT_LIMIT) {
    return NextResponse.json(
      { error: `Günde en fazla ${DAILY_PHOTO_PRODUCT_LIMIT} fotoğraftan ürün eklenebilir` },
      { status: 429 }
    );
  }

  try {
    const etsyProfileId = await getOrCreateEtsyProfileId(session.user.email);
    const result = await createPhotoProduct({
      userId: session.user.id,
      etsyProfileId,
      storeId,
      photo: new Uint8Array(await photo.arrayBuffer()),
      note: noteRaw || null,
      price: Math.round(price * 100) / 100,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    const delay = Math.max(0, new Date(result.scheduledAt).getTime() - Date.now());
    await enqueuePhotoProduct(result.id, delay);
    return NextResponse.json({ id: result.id, scheduledAt: result.scheduledAt }, { status: 201 });
  } catch (err) {
    console.error("[etsy/photo-products] oluşturulamadı:", err);
    return NextResponse.json({ error: "Ürün oluşturulamadı, tekrar dene" }, { status: 500 });
  }
}
