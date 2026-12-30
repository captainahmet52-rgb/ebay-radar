import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { buildFunnel, trafficMissingReason } from "@/lib/listing-health/funnel";
import { OAUTH_SCOPE_VERSION } from "@/lib/ebay/oauth";
import { storeName } from "@/lib/store-name";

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
    const [sum, stores, latest] = await Promise.all([
      prisma.listing.aggregate({
        where: { ...where, trafficAt: { not: null } },
        _sum: { impressions30d: true, views30d: true, sales30d: true },
      }),
      // _count.trafficAt yalnız dolu (verisi olan) satırları sayar.
      prisma.listing.groupBy({ by: ["ebayAccountId"], where, _count: { _all: true, trafficAt: true } }),
      prisma.listing.aggregate({ where, _max: { trafficAt: true } }),
    ]);

    // Hiç verisi olmayan mağazalar toplamlara girmiyor; adıyla ve sebebiyle söylenir.
    const emptyCounts = new Map(stores.filter((s) => s._count.trafficAt === 0).map((s) => [s.ebayAccountId, s._count._all]));
    const emptyAccounts = emptyCounts.size
      ? await prisma.ebayAccount.findMany({
          where: { userId, id: { in: [...emptyCounts.keys()] } },
          select: {
            id: true, ebayUserId: true, ebayUsername: true, marketplace: true, isActive: true, oauthScopeVersion: true,
            rotationLastRunAt: true, rotationLastResult: true,
          },
        })
      : [];

    return NextResponse.json({
      data: {
        windowDays: 30,
        listingsWithData: stores.reduce((n, s) => n + s._count.trafficAt, 0),
        activeListings: stores.reduce((n, s) => n + s._count._all, 0),
        storesWithoutData: emptyAccounts.map((a) => ({
          id: a.id,
          name: `${storeName(a)} (${a.marketplace})`,
          activeListings: emptyCounts.get(a.id) ?? 0,
          reason: trafficMissingReason(a, OAUTH_SCOPE_VERSION),
        })),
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
