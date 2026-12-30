// GET /api/messages/notices — kullanıcının KENDİ mağazalarına eBay'in gönderdiği uyarılar (kısıtlama/limit/politika/bilgi).
// Tenant izolasyonu: where.ebayAccount.userId = oturumdaki kullanıcı; hesap kimliği istekten ALINMAZ.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { storeName } from "@/lib/store-name";

const LIMIT = 30;
const WINDOW_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export const GET = requireAuth(async (_req, { userId }) => {
  try {
    const rows = await prisma.ebayNotice.findMany({
      where: { ebayAccount: { userId }, createdAt: { gte: new Date(Date.now() - WINDOW_DAYS * DAY_MS) } },
      orderBy: [{ receivedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: LIMIT,
      select: {
        id: true,
        subject: true,
        body: true,
        kind: true,
        receivedAt: true,
        createdAt: true,
        ebayAccount: { select: { ebayUserId: true, ebayUsername: true } },
      },
    });
    return NextResponse.json({
      data: rows.map(({ ebayAccount, receivedAt, createdAt, ...n }) => ({
        ...n,
        store: storeName(ebayAccount),
        receivedAt: (receivedAt ?? createdAt).toISOString(),
      })),
    });
  } catch (err) {
    console.error("[messages/notices GET]", err);
    return NextResponse.json({ error: "Sunucu hatası" }, { status: 500 });
  }
});
