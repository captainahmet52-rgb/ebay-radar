// Operasyon ayarları (OpsSetting: anahtar → JSON). Panelden değişen küçük ayarlar ve
// durum bilgisi burada: auto order posta kodu listeleri, bot nabzı, ScrapingBee yedek modu.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const OPS_KEYS = {
  zipList: (market: string) => `autoorder.zips.${market}`,
  botHeartbeat: "bot.heartbeat",
  scannerPrimary: "scanner.primary",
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

export async function recordBotHeartbeat(version: string | null, busy: boolean): Promise<void> {
  await setOps(OPS_KEYS.botHeartbeat, { at: new Date().toISOString(), version, busy } satisfies BotHeartbeat);
}

/** Eklentiler stok kontrolünü üstlendi mi? (true → ScrapingBee yalnız yedek) */
export async function isScannerPrimary(): Promise<boolean> {
  return (await getOps<boolean>(OPS_KEYS.scannerPrimary, false)) === true;
}
