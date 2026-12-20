// Operasyon ayarları (OpsSetting: anahtar → JSON). Panelden değişen küçük ayarlar ve
// durum bilgisi burada: auto order posta kodu listeleri, bot nabzı.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BOT_MARKETS, type BotMarket } from "@/lib/order-bot/market";

export const OPS_KEYS = {
  zipList: (market: string) => `autoorder.zips.${market}`,
  // Ülke başına bot nabzı (eski tek "bot.heartbeat" anahtarı artık okunmaz/yazılmaz)
  botHeartbeat: (market: string) => `bot.heartbeat.${market}`,
} as const;

export async function getOps<T>(key: string, fallback: T): Promise<T> {
  const row = await prisma.opsSetting.findUnique({ where: { key } });
  return row ? (row.value as T) : fallback;
}

export async function setOps(key: string, value: unknown): Promise<void> {
  const json = value as Prisma.InputJsonValue;
  await prisma.opsSetting.upsert({ where: { key }, create: { key, value: json }, update: { value: json } });
}

/** US: 5 haneli ZIP. UK: postcode (ör. "SW1A 1AA"). Geçersizler atılır, tekrarlar silinir. */
export function cleanZipList(market: string, raw: string[]): string[] {
  const re = market === "UK" ? /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/ : /^\d{5}$/;
  const out: string[] = [];
  for (const z of raw) {
    const v = z.trim().toUpperCase();
    if (re.test(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 50);
}

export async function getZipList(market: string): Promise<string[]> {
  const list = await getOps<string[]>(OPS_KEYS.zipList(market), []);
  return Array.isArray(list) ? list : [];
}

export interface BotHeartbeat {
  at: string;
  version: string | null;
  busy: boolean;
}

export async function recordBotHeartbeat(market: string, version: string | null, busy: boolean): Promise<void> {
  await setOps(OPS_KEYS.botHeartbeat(market), { at: new Date().toISOString(), version, busy } satisfies BotHeartbeat);
}

/** Bu süreden uzun ses vermeyen bot "kapalı" sayılır. */
export const BOT_DOWN_MS = 15 * 60_000;

/** Her ülkenin son nabzı (hiç bağlanmamışsa null). */
export async function getBotHeartbeats(): Promise<Record<BotMarket, BotHeartbeat | null>> {
  const [US, UK] = await Promise.all(BOT_MARKETS.map((m) => getOps<BotHeartbeat | null>(OPS_KEYS.botHeartbeat(m), null)));
  return { US, UK };
}

export function isBotOnline(hb: BotHeartbeat | null, now: Date): boolean {
  return Boolean(hb?.at && now.getTime() - new Date(hb.at).getTime() < BOT_DOWN_MS);
}
