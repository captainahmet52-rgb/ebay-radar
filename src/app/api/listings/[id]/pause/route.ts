import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { zeroEbayStock } from "@/lib/ebay/duplicates";

export const PUT = requireAuth(async (req, { userId, params }) => {
  try {
    const { id } = await params;

    const listing = await prisma.listing.findFirst({
      where: { id, userId },
      include: { ebayAccount: true, product: { select: { asin: true } } },
    });

    if (!listing) {
      return NextResponse.json(
        { error: "Listing bulunamadı veya erişim yetkiniz yok" },
        { status: 404 }
      );
    }

    if (listing.status === "pending_approval") {
      return NextResponse.json(
        { error: "Bu ilan onay bekliyor — Oto-Yükleme sayfasındaki onay listesinden onayla veya reddet" },
        { status: 400 }
      );
    }

    if (listing.status === "paused") {
      return NextResponse.json(
        { error: "Listing zaten duraklatılmış" },
        { status: 400 }
      );
    }

    // eBay'de adet 0 — olmazsa DB'ye dokunma (ilan satışta kalır, "duraklatıldı" görünmesin)
    try {
      await zeroEbayStock(listing);
    } catch (err) {
      console.error("[pause eBay]", err);
      return NextResponse.json(
        { error: "eBay duraklatma başarısız" },
        { status: 502 }
      );
    }

    const updated = await prisma.listing.update({
      where: { id },
      data: { status: "paused", currentQty: 0 },
    });

    return NextResponse.json(updated);
  } catch (err) {
    console.error("[listings/[id]/pause PUT]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
