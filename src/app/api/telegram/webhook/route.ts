// Telegram bot webhook'u — kullanıcı bota /start yazınca sohbet ID'sini söyler
// (panele yapıştırması için). Telegram'ın gizli başlığı (X-Telegram-Bot-Api-Secret-Token)
// TELEGRAM_WEBHOOK_SECRET ile eşleşmezse istek reddedilir.
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendTelegram } from "@/lib/telegram";

function secretOk(req: NextRequest): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  const got = req.headers.get("x-telegram-bot-api-secret-token");
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!secretOk(req)) return NextResponse.json({ ok: false }, { status: 401 });
  const update = (await req.json().catch(() => null)) as {
    message?: { chat?: { id?: number }; text?: string };
  } | null;
  const chatId = update?.message?.chat?.id;
  const text = update?.message?.text ?? "";
  if (chatId && /^\/(start|id)\b/.test(text)) {
    await sendTelegram(
      String(chatId),
      `Merhaba! Sohbet ID'n: ${chatId}\nBunu Lean Automation → Ayarlar → Telegram kutusuna yapıştır.`
    );
  }
  return NextResponse.json({ ok: true });
}
