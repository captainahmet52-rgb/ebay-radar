import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { endAndDeleteListing } from "@/lib/listings/end-and-delete";

// Listing silme: eBay'de ilan ÖNCE sonlandırılır (qty 0 + offer withdraw),
// ancak eBay onayladıktan SONRA DB satırı silinir. Aksi halde "sildim" denip
// eBay'de satılabilir kalır → OVERSELL. Mantık: src/lib/listings/end-and-delete.ts
export const DELETE = requireAuth(async (_req, { userId, params }) => {
  try {
    const { id } = await params;

    // Sahiplik kontrolü: listing oturum sahibinin mi?
    const listing = await prisma.listing.findFirst({
      where: { id, userId },
      select: {
        id: true,
        ebayListingId: true,
        ebaySku: true,
        ebayOfferId: true,
        ebayAccountId: true,
        product: { select: { asin: true } },
      },
    });

    if (!listing) {
      return NextResponse.json(
        { error: "Listing bulunamadı veya erişim yetkiniz yok" },
        { status: 404 }
      );
    }

    // eBay'de yayında ise önce sonlandır; başarısız olursa DB'yi SİLMEYİZ — oversell riski.
    const result = await endAndDeleteListing(listing);
    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            "eBay ilanı sonlandırılamadı — oversell riski nedeniyle silme iptal edildi. Lütfen tekrar deneyin.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({ data: { success: true } });
  } catch (err) {
    console.error("[listings/[id] DELETE]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
