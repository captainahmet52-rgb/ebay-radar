// AliExpress / 1688 arama sonucunu yöneticinin kendi Etsy mağazasına "fotoğraftan ürün" akışıyla gönderir.
import { prisma } from "@/lib/prisma";
import { convertCurrency } from "@/lib/exchange-rate";
import { createPhotoProduct, downloadImage } from "@/lib/etsy/photo-product";
import { DAILY_PHOTO_PRODUCT_LIMIT, NOTE_MAX, PHOTO_MAX_BYTES } from "@/lib/etsy/photo-core";
import { enqueuePhotoProduct } from "@/lib/queues";

const PRICE_MAX = 100_000;

export interface SendMatchInput {
  userId: string;
  etsyProfileId: string;
  listingId: string;
  productId: string;
  storeId: string;
  multiplier: number;
}

export type SendMatchResult =
  | { ok: true; id: string; price: number; currency: string }
  | { ok: false; error: string; status: number };

const DUPLICATE = { ok: false, error: "Bu ürün bu mağazaya zaten gönderildi", status: 409 } as const;

/** AliExpress / 1688 küçük resim ekini atar. */
export function fullImageUrl(url: string): string {
  return url.replace(/(\.(?:jpe?g|png|webp))_.*$/i, "$1");
}

export async function sendMatchItem(input: SendMatchInput): Promise<SendMatchResult> {
  const researchId = input.listingId.startsWith("arastir-") ? input.listingId.slice("arastir-".length) : null;
  const item = await prisma.etsyRadarMatchItem.findFirst({
    where: {
      productId: input.productId,
      match: researchId
        ? { research: { id: researchId, userId: input.userId } }
        : { listingId: input.listingId, source: "aliexpress" },
    },
    // Aynı ürün birden çok ifadede olabilir; ekranda görünen (ilk ifade) gönderilir.
    orderBy: { match: { listingId: "asc" } },
    include: { match: { select: { source: true } } },
  });
  if (!item) return { ok: false, error: "Ürün bulunamadı", status: 404 };
  if (!item.imageUrl || item.price === null || !item.currency) {
    return { ok: false, error: "Fiyatı veya fotoğrafı okunamayan ürün gönderilemez", status: 422 };
  }
  const store = await prisma.etsyStore.findFirst({ where: { id: input.storeId, userId: input.userId }, select: { currency: true } });
  if (!store) return { ok: false, error: "Mağaza bulunamadı", status: 404 };
  const sourceKey = `${item.match.source}:${input.productId}`;
  const existing = await prisma.etsyPhotoProduct.findFirst({ where: { etsyStoreId: input.storeId, sourceKey }, select: { id: true } });
  if (existing) return DUPLICATE;

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const today = await prisma.etsyPhotoProduct.count({ where: { userId: input.userId, createdAt: { gte: since } } });
  if (today >= DAILY_PHOTO_PRODUCT_LIMIT) {
    return { ok: false, error: `Günde en fazla ${DAILY_PHOTO_PRODUCT_LIMIT} fotoğraftan ürün eklenebilir`, status: 429 };
  }

  const converted = await convertCurrency(item.price * input.multiplier, item.currency, store.currency);
  const price = Math.round(converted * 100) / 100;
  if (!(price > 0) || price > PRICE_MAX) return { ok: false, error: "Satış fiyatı geçersiz", status: 422 };

  let photo: Uint8Array;
  try {
    photo = (await downloadImage(fullImageUrl(item.imageUrl), PHOTO_MAX_BYTES)).bytes;
  } catch (error) {
    console.warn("[etsy/radar-send] fotoğraf indirilemedi:", error);
    return { ok: false, error: "Ürün fotoğrafı indirilemedi", status: 502 };
  }

  let created;
  try {
    created = await createPhotoProduct({
      userId: input.userId,
      etsyProfileId: input.etsyProfileId,
      storeId: input.storeId,
      photo,
      note: `Supplier title, for facts only; never repeat brand names or handmade/vintage claims from it: ${item.title}`.slice(0, NOTE_MAX),
      price,
      sourceKey,
    });
  } catch (error) {
    // Aynı anda iki istek: benzersiz anahtar ikincisini durdurur.
    if ((error as { code?: string }).code === "P2002") return DUPLICATE;
    throw error;
  }
  if (!created.ok) return created;

  try {
    await enqueuePhotoProduct(created.id, Math.max(0, new Date(created.scheduledAt).getTime() - Date.now()));
  } catch (error) {
    // Satır kalırsa benzersiz anahtar tekrar denemeyi engeller.
    await prisma.etsyPhotoProduct.delete({ where: { id: created.id } });
    throw error;
  }
  return { ok: true, id: created.id, price, currency: store.currency };
}
