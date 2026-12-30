// GET /api/cases?tab=open|closed&cursor=<id> — kullanıcının eBay talepleri (50'şer, cursor).
// Salt okunur. Yalnız kullanıcının KENDİ mağazalarının talepleri döner (tenant izolasyonu).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { ebayCaseUrl, type CaseKind } from "@/lib/ebay/cases-core";
import { storeName } from "@/lib/store-name";

const PAGE_SIZE = 50;

const Query = z.object({
  tab: z.enum(["open", "closed"]).default("open"),
  cursor: z.string().min(1).max(64).optional(),
});

export const GET = requireAuth(async (req, { userId }) => {
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { tab, cursor } = parsed.data;

  try {
    const open = tab === "open";
    const rows = await prisma.ebayCase.findMany({
      where: { ebayAccount: { userId }, closedAt: open ? null : { not: null } },
      orderBy: open
        ? [{ respondBy: { sort: "asc", nulls: "last" } }, { id: "asc" }]
        : [{ closedAt: "desc" }, { id: "asc" }],
      take: PAGE_SIZE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        kind: true,
        externalId: true,
        itemId: true,
        orderId: true,
        buyer: true,
        status: true,
        respondBy: true,
        amount: true,
        currency: true,
        openedAt: true,
        closedAt: true,
        ebayAccount: { select: { ebayUserId: true, ebayUsername: true, marketplace: true } },
      },
    });
    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;

    const [openCount, closedCount] = await Promise.all([
      prisma.ebayCase.count({ where: { ebayAccount: { userId }, closedAt: null } }),
      prisma.ebayCase.count({ where: { ebayAccount: { userId }, closedAt: { not: null } } }),
    ]);

    return NextResponse.json({
      data: page.map(({ ebayAccount, ...c }) => ({
        ...c,
        store: storeName(ebayAccount),
        marketplace: ebayAccount.marketplace,
        ebayUrl: ebayCaseUrl(c.kind as CaseKind, ebayAccount.marketplace),
      })),
      meta: { nextCursor: hasMore ? page[page.length - 1].id : null, openCount, closedCount },
    });
  } catch (err) {
    console.error("[cases GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
