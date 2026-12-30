import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { csvDay, csvDownload, EXPORT_PAGE } from "@/lib/csv";
import { storeName } from "@/lib/store-name";

const STATUS: Record<string, string> = {
  active: "Aktif",
  paused: "Duraklatıldı",
  ended: "Kapatıldı",
  draft: "Taslak",
  pending_approval: "Onay bekliyor",
};

const HEADERS = ["ASIN", "eBay ilan no", "Mağaza", "Başlık", "Durum", "eBay fiyatı", "Amazon fiyatı", "Adet", "30 gün satış", "Yüklenme tarihi"];

export const GET = requireAuth(async (req, { userId }) => {
  const rl = rateLimit(`export-listings:${userId}`, 10, 5 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Çok fazla indirme — biraz bekle." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  }
  const ebayAccountId = new URL(req.url).searchParams.get("ebayAccountId") || undefined;

  return csvDownload("ilanlar", HEADERS, async (cursor) => {
    const rows = await prisma.listing.findMany({
      where: { userId, ebayAccountId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: EXPORT_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        ebayListingId: true,
        status: true,
        currentPrice: true,
        currentQty: true,
        sales30d: true,
        createdAt: true,
        product: { select: { asin: true, title: true, amazonPrice: true } },
        ebayAccount: { select: { ebayUserId: true, ebayUsername: true } },
      },
    });
    return rows.map((l) => ({
      id: l.id,
      cells: [
        l.product.asin,
        l.ebayListingId,
        storeName(l.ebayAccount),
        l.product.title,
        STATUS[l.status] ?? l.status,
        l.currentPrice,
        l.product.amazonPrice,
        l.currentQty,
        l.sales30d,
        csvDay(l.createdAt),
      ],
    }));
  }) as NextResponse;
});
