// GET /api/messages?cursor=<id> — son 30 günün alıcı mesajları (50'şer, cursor). Yalnız kullanıcının mağazaları.
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { MESSAGES_WINDOW_DAYS, canReplyTo } from "@/lib/ebay/messages-core";
import { storeName } from "@/lib/store-name";

const PAGE_SIZE = 50;
const BODY_PREVIEW = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

const Query = z.object({ cursor: z.string().min(1).max(64).optional() });

export const GET = requireAuth(async (req, { userId }) => {
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { cursor } = parsed.data;
  const since = new Date(Date.now() - MESSAGES_WINDOW_DAYS * DAY_MS);

  try {
    const rows = await prisma.ebayBuyerMessage.findMany({
      where: { ebayAccount: { userId }, createdAt: { gte: since } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        messageId: true,
        itemId: true,
        sender: true,
        subject: true,
        body: true,
        category: true,
        status: true,
        reply: true,
        error: true,
        createdAt: true,
        ebayAccount: { select: { ebayUserId: true, ebayUsername: true } },
      },
    });
    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
    return NextResponse.json({
      data: page.map(({ ebayAccount, messageId, ...m }) => ({
        ...m,
        body: m.body.slice(0, BODY_PREVIEW),
        store: storeName(ebayAccount),
        canReply: canReplyTo({ messageId, itemId: m.itemId, sender: m.sender, status: m.status }),
      })),
      meta: { nextCursor: hasMore ? page[page.length - 1].id : null },
    });
  } catch (err) {
    console.error("[messages GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
