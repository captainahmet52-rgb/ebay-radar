import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-helpers";
import { isPhotoProductConfigured } from "@/lib/etsy/photo-product";
import { matchKeySchema } from "@/lib/etsy/radar-match";
import { sendMatchItem } from "@/lib/etsy/radar-send";
import { sellerContext } from "@/lib/etsy/route-utils";

const schema = z.object({
  listingId: matchKeySchema,
  productId: z.string().regex(/^\d{6,20}$/),
  storeId: z.string().uuid(),
  multiplier: z.number().min(1).max(20),
});

export const POST = requireAdmin(async (request) => {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  if (!isPhotoProductConfigured()) {
    return NextResponse.json(
      { error: "AI görsel/metin servisi henüz açılmadı (yönetici anahtarları girmeli)" },
      { status: 503 }
    );
  }
  try {
    const seller = await sellerContext();
    if (seller instanceof NextResponse) return seller;
    const result = await sendMatchItem({ userId: seller.userId, etsyProfileId: seller.profileId, ...parsed.data });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    const { id, price, currency } = result;
    return NextResponse.json({ data: { id, price, currency } }, { status: 201 });
  } catch (error) {
    console.error("Etsy radar ürünü gönderilemedi", error);
    return NextResponse.json({ error: "Ürün gönderilemedi, tekrar dene" }, { status: 500 });
  }
});
