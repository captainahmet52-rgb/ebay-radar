// GET /api/extension/orders — eklentideki "Kendin Gönder" listesi (kullanıcının KENDİ
// Amazon hesabıyla vereceği siparişler + takip bekleyenler). Kimlik: eklenti anahtarı.
// Alıcı adresi yalnız siparişin sahibine (satıcıya) döner — eBay'de de zaten görüyor.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateExtension } from "@/lib/extension-auth";

const LIMIT = 50;

export async function GET(req: NextRequest) {
  const userId = await authenticateExtension(req);
  if (!userId) return NextResponse.json({ error: "Eklenti anahtarı geçersiz" }, { status: 401 });

  const orders = await prisma.order.findMany({
    where: {
      userId,
      fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] },
      trackingNumber: null,
      OR: [
        { managedStatus: "awaiting_admin" },
        { managedStatus: "self_order" },
        { managedStatus: null },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: LIMIT,
    include: {
      listing: {
        select: {
          variantAspects: true,
          product: { select: { asin: true, title: true, amazonMarket: true, imageUrl: true, amazonPrice: true } },
          ebayAccount: { select: { marketplace: true, ebayUsername: true } },
        },
      },
    },
  });

  // "Siparişi Lean göndersin" açıksa eklenti "Siparişi ver" düğmesini kilitler (🔒 Lean gönderecek)
  const owner = await prisma.user.findUnique({ where: { id: userId }, select: { botAutoOrder: true } });

  return NextResponse.json({
    botAutoOrder: Boolean(owner?.botAutoOrder),
    data: orders.map((o) => ({
      id: o.id,
      ebayOrderId: o.ebayOrderId,
      soldPrice: o.soldPrice,
      createdAt: o.createdAt,
      autoOrderStatus: o.autoOrderStatus,
      autoOrderError: o.autoOrderError,
      amazonOrderId: o.amazonOrderId,
      quantity: 1,
      product: o.listing.product,
      variant: o.listing.variantAspects,
      marketplace: o.listing.ebayAccount.marketplace,
      // Hediye notundaki "From"; ad henüz okunmadıysa null (eklenti genel uyarıyı gösterir)
      store: o.listing.ebayAccount.ebayUsername,
      shipTo: {
        name: o.shipToName,
        line1: o.shipToLine1,
        line2: o.shipToLine2,
        city: o.shipToCity,
        state: o.shipToState,
        zip: o.shipToZip,
        country: o.shipToCountry,
        phone: o.shipToPhone,
      },
    })),
  });
}
