import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { buildFunnel } from "@/lib/listing-health/funnel";

const QuerySchema = z.object({ ebayAccountId: z.string().min(1).max(64).optional() });

// Huni kartları: kullanıcının aktif ilanlarının son-30-gün toplam trafiği (veritabanında SUM — 100K ilanda tek sorgu).
export const GET = requireAuth(async (req, { userId }) => {
  try {
    const q = QuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) return NextResponse.json({ error: "Geçersiz parametre" }, { status: 400 });
    const { ebayAccountId } = q.data;

    if (ebayAccountId) {
      const own = await prisma.ebayAccount.findFirst({ where: { id: ebayAccountId, userId }, select: { id: true } });
      if (!own) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });
    }

    const where = { userId, status: "active", ...(ebayAccountId ? { ebayAccountId } : {}) };
    const [sum, withData, latest] = await Promise.all([
      prisma.listing.aggregate({
        where: { ...where, trafficAt: { not: null } },
        _sum: { impressions30d: true, views30d: true, sales30d: true },
      }),
      prisma.listing.count({ where: { ...where, trafficAt: { not: null } } }),
      prisma.listing.aggregate({ where, _max: { trafficAt: true } }),
    ]);

    return NextResponse.json({
      data: {
        windowDays: 30,
        listingsWithData: withData,
        trafficAt: latest._max.trafficAt,
        funnel: buildFunnel({
          impressions: sum._sum.impressions30d ?? 0,
          views: sum._sum.views30d ?? 0,
          sales: sum._sum.sales30d ?? 0,
        }),
      },
    });
  } catch (err) {
    console.error("[listings/traffic GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
