// GET /api/user/telegram-welcome — "Paketin açıldı" penceresi için tek sunucu kontrolü.
// Yalnız oturumdaki kullanıcının kendi verisi döner; hiçbir sorgu userId filtresiz değildir.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { botUsername, isTelegramConfigured } from "@/lib/telegram";
import { evaluateWelcome } from "@/lib/telegram-welcome";

const LIMIT = 100;

export const GET = requireAuth(async (_req, { userId }) => {
  const [user, ebay, amazon, shopify, etsy] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true, telegramChatId: true } }),
    prisma.ebayAccount.findMany({ where: { userId }, select: { paidUntil: true }, take: LIMIT }),
    prisma.amazonAccount.findMany({ where: { userId }, select: { paidUntil: true }, take: LIMIT }),
    prisma.shopifyAccount.findMany({ where: { userId }, select: { paidUntil: true }, take: LIMIT }),
    prisma.etsyStore.findMany({
      where: { userId },
      select: { status: true, paymentStatus: true, planExpiresAt: true },
      take: LIMIT,
    }),
  ]);
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const status = evaluateWelcome({
    now: new Date(),
    userId,
    role: user.role,
    telegramChatId: user.telegramChatId,
    botReady: isTelegramConfigured() && Boolean(botUsername("customer")),
    ebay,
    amazon,
    shopify,
    etsy,
  });
  return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
});
