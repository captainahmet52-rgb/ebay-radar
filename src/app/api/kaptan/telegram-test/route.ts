// POST /api/kaptan/telegram-test — kullanıcının KENDİ Telegram sohbetine deneme mesajı (dakikada 1).
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireKaptan } from "@/lib/kaptan/access";
import { isTelegramConfigured, sendTelegram } from "@/lib/telegram";

const MIN_GAP_MS = 60_000;
const lastSent = new Map<string, number>();

export const POST = requireKaptan(async (_req, { userId }) => {
  if (!isTelegramConfigured("ops")) return NextResponse.json({ error: "Telegram bu sistemde kurulu değil" }, { status: 503 });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
  if (!user?.telegramChatId) return NextResponse.json({ error: "Telegram bağlı değil — Ayarlar sekmesinden \"Telegram'ı bağla\" butonuna bas" }, { status: 400 });

  const now = Date.now();
  const prev = lastSent.get(userId) ?? 0;
  if (now - prev < MIN_GAP_MS) {
    const wait = Math.ceil((MIN_GAP_MS - (now - prev)) / 1000);
    return NextResponse.json({ error: `Çok sık denedin — ${wait} sn sonra tekrar dene` }, { status: 429 });
  }
  lastSent.set(userId, now);
  if (lastSent.size > 200) {
    for (const [k, t] of lastSent) if (now - t > MIN_GAP_MS) lastSent.delete(k);
  }

  const ok = await sendTelegram(user.telegramChatId, "⚓ Kaptan Paneli deneme mesajı — Telegram bağlantın çalışıyor. Sabah 09:00 özet, akşam 19:00 kontrol, acil işler anında gelecek.", "ops");
  if (!ok) return NextResponse.json({ error: "Mesaj gönderilemedi — sohbet kimliğini kontrol et" }, { status: 502 });
  return NextResponse.json({ ok: true });
});
