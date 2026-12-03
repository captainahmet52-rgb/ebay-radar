// Telegram test mesajı — kullanıcı bağlantısını doğrular.
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/api-helpers";
import { isTelegramConfigured, notifyUserTelegram } from "@/lib/telegram";

export const POST = requireAuth(async (_req, { userId }) => {
  if (!isTelegramConfigured()) {
    return NextResponse.json({ error: "Telegram botu henüz kurulmadı (yönetici TELEGRAM_BOT_TOKEN eklemeli)" }, { status: 503 });
  }
  const ok = await notifyUserTelegram(userId, "✅ Lean Automation bağlantısı çalışıyor. eBay alıcı mesajları buraya gelecek.");
  if (!ok) return NextResponse.json({ error: "Gönderilemedi — sohbet ID'sini kontrol et ve bota /start yaz" }, { status: 400 });
  return NextResponse.json({ ok: true });
});
