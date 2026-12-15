// Tek tıkla Telegram bağlama: panel kısa ömürlü bir jeton üretir, kullanıcı t.me/<bot>?start=<jeton>
// bağlantısını açar, bot webhook'u jetonu tüketip sohbeti hesaba bağlar. Ham jeton ASLA saklanmaz
// ya da loglanmaz — yalnız sha256 özeti tutulur. Jeton hangi bot için üretildiyse yalnız o botun
// webhook'u tüketebilir (müşteri botu ↔ ekip botu karışmaz).

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { TelegramBot } from "@/lib/telegram";

export const LINK_TOKEN_TTL_MS = 15 * 60 * 1000;
const TOKEN_BYTES = 24;
/** Telegram start parametresi kuralı: [A-Za-z0-9_-]{1,64}; bizimki 24 bayt → 32 karakter base64url. */
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

export interface LinkedUser {
  id: string;
  role: string;
  isAffiliate: boolean;
}

export function isValidLinkToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export function hashLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function buildStartUrl(botUsername: string, token: string): string {
  return `https://t.me/${botUsername.replace(/^@/, "")}?start=${token}`;
}

/** Ekip botunu kullanabilen hesaplar: Kaptan (operator), admin, partner (isAffiliate). */
export function isOpsEligible(u: { role: string; email?: string | null; isAffiliate: boolean }): boolean {
  if (u.role === "operator" || u.role === "admin" || u.isAffiliate) return true;
  const admins = (process.env.ADMIN_EMAIL ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  return Boolean(u.email && admins.includes(u.email));
}

export async function canUseOpsBot(userId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, email: true, isAffiliate: true } });
  return Boolean(u && isOpsEligible(u));
}

/** Yeni jeton üretir (öncekini geçersiz kılar), yalnız sha256 + son kullanma + bot saklanır. */
export async function createLinkToken(userId: string, bot: TelegramBot = "customer", now: Date = new Date()): Promise<string> {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  await prisma.user.update({
    where: { id: userId },
    data: {
      telegramLinkTokenHash: hashLinkToken(token),
      telegramLinkExpiresAt: new Date(now.getTime() + LINK_TOKEN_TTL_MS),
      telegramLinkBot: bot,
    },
  });
  return token;
}

/**
 * Jetonu tüketir: süresi dolmamış, bu bot için üretilmiş ve eşleşen kullanıcının sohbetini kaydeder.
 * Atomik: son güncelleme hash+süre+bot koşuluyla yapılır, ikinci tüketim null döner.
 * Aynı chatId başka hesapta da olabilir (aynı Telegram'ı birkaç hesap paylaşabilir).
 */
export async function consumeLinkToken(
  token: string,
  chatId: string,
  bot: TelegramBot = "customer",
  now: Date = new Date()
): Promise<LinkedUser | null> {
  if (!isValidLinkToken(token)) return null;
  const hash = hashLinkToken(token);
  const user = await prisma.user.findFirst({
    where: { telegramLinkTokenHash: hash, telegramLinkBot: bot, telegramLinkExpiresAt: { gt: now } },
    select: { id: true, role: true, isAffiliate: true },
  });
  if (!user) return null;
  const claimed = await prisma.user.updateMany({
    where: { id: user.id, telegramLinkTokenHash: hash, telegramLinkBot: bot, telegramLinkExpiresAt: { gt: now } },
    data: { telegramChatId: chatId, telegramLinkTokenHash: null, telegramLinkExpiresAt: null, telegramLinkBot: null },
  });
  return claimed.count === 1 ? user : null;
}
