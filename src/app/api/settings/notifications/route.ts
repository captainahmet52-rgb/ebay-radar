// Bildirim + eBay otomatik cevap ayarları (kullanıcı başına).
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { botUsername, isTelegramConfigured, isValidChatId } from "@/lib/telegram";

export const GET = requireAuth(async (_req, { userId }) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { telegramChatId: true, ebayAutoReplyEnabled: true, telegramLinkTokenHash: true, telegramLinkExpiresAt: true },
  });
  const recent = await prisma.ebayBuyerMessage.findMany({
    where: { ebayAccount: { userId } },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { id: true, sender: true, subject: true, body: true, category: true, status: true, reply: true, createdAt: true },
  });
  return NextResponse.json({
    data: {
      telegramChatId: user?.telegramChatId ?? "",
      ebayAutoReplyEnabled: user?.ebayAutoReplyEnabled ?? true,
      telegramBotReady: isTelegramConfigured(),
      telegramBotUsername: botUsername("customer") ?? null,
      telegramOpsBotReady: isTelegramConfigured("ops"),
      telegramOpsBotUsername: botUsername("ops") ?? null,
      // Bağlama bağlantısı üretildi ve henüz kullanılmadı (hash hiçbir zaman dışarı verilmez)
      telegramLinkPending: Boolean(user?.telegramLinkTokenHash && user.telegramLinkExpiresAt && user.telegramLinkExpiresAt > new Date()),
      recentMessages: recent,
    },
  });
});

const Body = z.object({
  telegramChatId: z.string().max(25).optional(),
  ebayAutoReplyEnabled: z.boolean().optional(),
});

export const PUT = requireAuth(async (req, { userId }) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const { telegramChatId, ebayAutoReplyEnabled } = parsed.data;
  const chat = telegramChatId?.trim();
  if (chat && !isValidChatId(chat)) {
    return NextResponse.json({ error: "Telegram sohbet ID'si sayı olmalı (bota /start yaz, ID'yi o söyler)" }, { status: 400 });
  }
  await prisma.user.update({
    where: { id: userId },
    data: {
      ...(telegramChatId !== undefined ? { telegramChatId: chat || null } : {}),
      ...(ebayAutoReplyEnabled !== undefined ? { ebayAutoReplyEnabled } : {}),
    },
  });
  return NextResponse.json({ ok: true });
});
