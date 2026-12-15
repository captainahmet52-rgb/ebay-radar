import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { fulfillEbayOrder, InsufficientWalletError } from "@/lib/ebay/fulfill-order";
import { TrackingConversionDisabledError } from "@/lib/tracking";

/**
 * POST /api/orders/[id]/fulfill
 * Siparişi kargolar: çevirme sağlayıcısından geçerli takip no al → eBay'e yükle → cüzdandan $0.43.
 * Çevirme şu an KAPALI: 410 döner, ücret alınmaz. Takip numarası POST /api/orders/[id]/tracking ile girilir.
 */
export const POST = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;

    // Sahiplik kontrolü
    const order = await prisma.order.findFirst({ where: { id, userId }, select: { id: true } });
    if (!order) {
      return NextResponse.json({ error: "Sipariş bulunamadı" }, { status: 404 });
    }

    try {
      const result = await fulfillEbayOrder(id);
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof TrackingConversionDisabledError) {
        return NextResponse.json({ error: err.message, manualTracking: true }, { status: 410 });
      }
      if (err instanceof InsufficientWalletError) {
        return NextResponse.json({ error: "Yetersiz bakiye — cüzdana yükle", needTopUp: true }, { status: 402 });
      }
      const msg = err instanceof Error ? err.message : "Kargolama başarısız";
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  } catch (err) {
    console.error("[orders/[id]/fulfill POST]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
