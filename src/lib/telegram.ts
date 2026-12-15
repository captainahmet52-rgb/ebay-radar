// Telegram bildirimi — kullanıcının kendi sohbetine (User.telegramChatId).
// İKİ bot var:
//   - "customer": müşteri botu (TELEGRAM_BOT_TOKEN / _USERNAME / TELEGRAM_WEBHOOK_SECRET)
//   - "ops": ekip botu — Kaptan, partner, sahip (TELEGRAM_OPS_BOT_TOKEN / _USERNAME / TELEGRAM_OPS_WEBHOOK_SECRET)
// Özel sohbette chat_id = kullanıcının Telegram id'si, iki bot için de aynıdır; ama bir bot
// yalnız KENDİSİNİ başlatmış kullanıcıya yazabilir. Anahtarlar ASLA loglanmaz.
// Düz metin gönderilir (parse_mode yok → alıcı mesajındaki karakterler biçim bozamaz / enjeksiyon yok).

import { prisma } from "@/lib/prisma";

const API = "https://api.telegram.org";
const MAX_TEXT = 3800; // Telegram sınırı 4096

export type TelegramBot = "customer" | "ops";

export const TELEGRAM_BOTS: readonly TelegramBot[] = ["customer", "ops"];

const ENV_NAMES: Record<TelegramBot, { token: string; username: string; secret: string }> = {
  customer: { token: "TELEGRAM_BOT_TOKEN", username: "TELEGRAM_BOT_USERNAME", secret: "TELEGRAM_WEBHOOK_SECRET" },
  ops: { token: "TELEGRAM_OPS_BOT_TOKEN", username: "TELEGRAM_OPS_BOT_USERNAME", secret: "TELEGRAM_OPS_WEBHOOK_SECRET" },
};

export function isTelegramBot(value: unknown): value is TelegramBot {
  return value === "customer" || value === "ops";
}

function readEnv(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

export function botToken(bot: TelegramBot = "customer"): string | undefined {
  return readEnv(ENV_NAMES[bot].token);
}

/** Bot kullanıcı adı (başında @ olmadan). */
export function botUsername(bot: TelegramBot = "customer"): string | undefined {
  return readEnv(ENV_NAMES[bot].username)?.replace(/^@/, "");
}

export function botWebhookSecret(bot: TelegramBot = "customer"): string | undefined {
  return readEnv(ENV_NAMES[bot].secret);
}

export function isTelegramConfigured(bot: TelegramBot = "customer"): boolean {
  return Boolean(botToken(bot));
}

/** Sohbet ID biçimi: sayı (grup ise eksi işaretli). */
export function isValidChatId(value: string): boolean {
  return /^-?\d{5,20}$/.test(value.trim());
}

export async function sendTelegram(chatId: string, text: string, bot: TelegramBot = "customer"): Promise<boolean> {
  const token = botToken(bot);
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
export async function notifyUserTelegram(userId: string, text: string, bot: TelegramBot = "customer"): Promise<boolean> {
  if (!isTelegramConfigured(bot)) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { telegramChatId: true } });
  if (!user?.telegramChatId) return false;
  return sendTelegram(user.telegramChatId, text, bot);
}

/** Ekip (Kaptan / partner / sahip) bildirimi — ekip botundan gider. */
export function notifyOpsTelegram(userId: string, text: string): Promise<boolean> {
  return notifyUserTelegram(userId, text, "ops");
}
