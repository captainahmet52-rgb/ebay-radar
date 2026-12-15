// POST /api/partner/telegram-test — kullanıcının KENDİ Telegram sohbetine deneme mesajı (dakikada 1).
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePartner } from "@/lib/partner/access";
import { isTelegramConfigured, sendTelegram } from "@/lib/telegram";

const MIN_GAP_MS = 60_000;
const MAX_TRACKED = 200;
const lastSent = new Map<string, number>();

export const POST = requirePartner(async (_req, { userId }) => {
  if (!isTelegramConfigured("ops")) return NextResponse.json({ error: "Telegram bu sistemde kurulu değil" }, { status: 503 });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
  if (!user?.telegramChatId) return NextResponse.json({ error: "Telegram bağlı değil — önce \"Telegram'ı bağla\" butonuna bas" }, { status: 400 });

  const now = Date.now();
  const prev = lastSent.get(userId) ?? 0;
  if (now - prev < MIN_GAP_MS) {
    const wait = Math.ceil((MIN_GAP_MS - (now - prev)) / 1000);
    return NextResponse.json({ error: `Çok sık denedin — ${wait} sn sonra tekrar dene` }, { status: 429 });
  }
  lastSent.set(userId, now);
  if (lastSent.size > MAX_TRACKED) {
    for (const [k, t] of lastSent) if (now - t > MIN_GAP_MS) lastSent.delete(k);
  }

  const ok = await sendTelegram(user.telegramChatId, "🤝 Partner Paneli deneme mesajı — Telegram bağlantın çalışıyor. Hatırlatmalar ve akşam 20:00 koç raporu buraya gelecek.", "ops");
  if (!ok) return NextResponse.json({ error: "Mesaj gönderilemedi — sohbet kimliğini kontrol et" }, { status: 502 });
  return NextResponse.json({ ok: true });
});
