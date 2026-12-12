import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const QuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// Rotasyon geçmişi (ListingEvent type=rotated), sayfalı.
export const GET = requireAuth(async (req, { userId, params }) => {
  try {
    const { accountId } = await params;
    const acc = await prisma.ebayAccount.findFirst({ where: { id: accountId, userId }, select: { id: true } });
    if (!acc) return NextResponse.json({ error: "Mağaza bulunamadı" }, { status: 404 });

    const q = QuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!q.success) return NextResponse.json({ error: "Geçersiz sayfa parametresi" }, { status: 400 });
    const { page, limit } = q.data;

    const where = { ebayAccountId: acc.id, type: "rotated" };
    const [rows, total] = await Promise.all([
      prisma.listingEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: { id: true, createdAt: true, detail: true, oldValue: true, listingId: true, productId: true },
      }),
      prisma.listingEvent.count({ where }),
    ]);

    const productIds = [...new Set(rows.map((r) => r.productId).filter((x): x is string => Boolean(x)))];
    const products = productIds.length
      ? await prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, asin: true, title: true } })
      : [];
    const byId = new Map(products.map((p) => [p.id, p]));

    return NextResponse.json({
      data: rows.map((r) => ({
        id: r.id,
        at: r.createdAt,
        detail: r.detail,
        impressions30d: r.oldValue,
        asin: r.productId ? (byId.get(r.productId)?.asin ?? null) : null,
        title: r.productId ? (byId.get(r.productId)?.title ?? null) : null,
      })),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    console.error("[health history GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
