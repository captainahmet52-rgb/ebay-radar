// Telegram bildirimi — kullanıcının kendi sohbetine (User.telegramChatId).
// Bot anahtarı TELEGRAM_BOT_TOKEN env'de (ASLA loglanmaz). Düz metin gönderilir
// (parse_mode yok → alıcı mesajındaki karakterler biçim bozamaz / enjeksiyon yok).

import { prisma } from "@/lib/prisma";

const API = "https://api.telegram.org";
const MAX_TEXT = 3800; // Telegram sınırı 4096

export function isTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN);
}

/** Sohbet ID biçimi: sayı (grup ise eksi işaretli). */
export function isValidChatId(value: string): boolean {
  return /^-?\d{5,20}$/.test(value.trim());
}

export async function sendTelegram(chatId: string, text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !isValidChatId(chatId)) return false;
  try {
    const res = await fetch(`${API}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, MAX_TEXT), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Kullanıcının Telegram'ı bağlıysa bildirim gönderir; değilse sessizce geçer. */
export async function notifyUserTelegram(userId: string, text: string): Promise<boolean> {
  if (!isTelegramConfigured()) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
  if (!user?.telegramChatId) return false;
  return sendTelegram(user.telegramChatId, text);
}
