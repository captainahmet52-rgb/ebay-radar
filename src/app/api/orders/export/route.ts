import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { csvDay, csvDownload, EXPORT_PAGE } from "@/lib/csv";
import { marketCurrency, orderCost } from "@/lib/orders/order-cost";
import { storeName } from "@/lib/store-name";

const STATUS: Record<string, string> = {
  pending: "Bekliyor",
  verified: "Doğrulandı",
  cancelled: "İptal",
  fulfilled: "Tamamlandı",
};

const HEADERS = ["Sipariş no", "Tarih", "Mağaza", "ASIN", "Ürün", "Satış", "Maliyet", "Maliyet para birimi", "Maliyet türü", "eBay kesintisi", "Reklam ücreti", "Net kâr", "Amazon sipariş no", "Amazon hesabı", "Kargo", "Takip no", "Durum", "Not"];

const money = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

export const GET = requireAuth(async (req, { userId }) => {
  const rl = rateLimit(`export-orders:${userId}`, 10, 5 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Çok fazla indirme — biraz bekle." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  }
  const ebayAccountId = new URL(req.url).searchParams.get("ebayAccountId") || undefined;

  return csvDownload("siparisler", HEADERS, async (cursor) => {
    const rows = await prisma.order.findMany({
      where: { userId, ...(ebayAccountId ? { listing: { ebayAccountId } } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: EXPORT_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      // Alıcı adı/adresi/telefonu bilerek seçilmiyor
      select: {
        id: true,
        ebayOrderId: true,
        createdAt: true,
        soldPrice: true,
        amazonPaidTotal: true,
        sourceCostUsd: true,
        markupUsd: true,
        placedBy: true,
        autoOrderStatus: true,
        orderChargePaidAt: true,
        amazonPriceAtSale: true,
        ebayFeeActual: true,
        soldViaAd: true,
        adRatePct: true,
        netProfit: true,
        amazonOrderId: true,
        carrierCode: true,
        trackingNumber: true,
        fulfillmentStatus: true,
        sellerNote: true,
        amazonBuyer: { select: { name: true } },
        listing: {
          select: {
            product: { select: { asin: true, title: true, amazonMarket: true } },
            ebayAccount: { select: { ebayUserId: true, ebayUsername: true, marketplace: true } },
          },
        },
      },
    });
    return rows.map((o) => {
      const cost = orderCost(o, marketCurrency(o.listing.product.amazonMarket, o.listing.ebayAccount.marketplace));
      return {
        id: o.id,
        cells: [
          o.ebayOrderId,
          csvDay(o.createdAt),
          storeName(o.listing.ebayAccount),
          o.listing.product.asin,
          o.listing.product.title,
          money(o.soldPrice),
          money(cost?.value ?? null),
          cost?.currency,
          cost && (cost.real ? "Gerçek" : "Tahmini"),
          money(o.ebayFeeActual),
          money(o.soldViaAd ? ((o.soldPrice ?? 0) * (o.adRatePct ?? 0)) / 100 : 0),
          money(o.netProfit),
          o.amazonOrderId,
          o.amazonBuyer?.name,
          o.carrierCode,
          o.trackingNumber,
          STATUS[o.fulfillmentStatus] ?? o.fulfillmentStatus,
          o.sellerNote,
        ],
      };
    });
  }) as NextResponse;
});
