// Sipariş botunun ülkesi. Bot ülkesi İSTEKTE gelir (eklentide elle seçilir); varsayılan YOK:
// seçilmemiş/eski sürüm bot hiçbir sipariş almaz (yanlış Amazon'dan alım olmasın).

export const BOT_MARKETS = ["US", "UK"] as const;
export type BotMarket = (typeof BOT_MARKETS)[number];

export const MARKET_REQUIRED_MESSAGE = "Bot eski sürüm ya da ülkesi seçilmemiş — eklentiyi güncelle";

/** "US" | "UK" ise döner; başka her şey (boş, küçük harf, DE…) null. */
export function parseBotMarket(value: unknown): BotMarket | null {
  return BOT_MARKETS.find((m) => m === value) ?? null;
}
