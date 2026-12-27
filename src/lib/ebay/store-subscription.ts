// eBay Mağaza (Store) aboneliği — YALNIZ BİLGİ amaçlı. Hiçbir şey satın almaz/yükseltmez.
//
// Kaynak: Sell Account API  GET /sell/account/v1/subscription  (sell.account kapsamı — mevcut)
// Doğrulanan yanıt şekli (developer.ebay.com, 2026-12):
//   { total, subscriptions: [{ marketplaceId, subscriptionId, subscriptionLevel: "Featured"|"Starter"|..,
//                              subscriptionType: "STORE_PLAN", term: { value, unit } }] }
// Mağaza aboneliği yoksa liste boş gelir → NONE. Çağrı hata verirse null (bilinmiyor) — yanlış
// "NONE" yazılıp satıcıya yanlış tavsiye verilmesin diye.

import { z } from "zod";

export type StoreTier = "NONE" | "STARTER" | "BASIC" | "PREMIUM" | "ANCHOR" | "ENTERPRISE";

/** Küçükten büyüğe sıralı paket listesi. */
export const STORE_TIER_ORDER: readonly StoreTier[] = ["NONE", "STARTER", "BASIC", "PREMIUM", "ANCHOR", "ENTERPRISE"];

/**
 * Pakete göre aylık ÜCRETSİZ ilan hakkı (adet).
 * eBay'in yayımladığı liste, değişebilir — resmi sayfadan zaman zaman doğrulanmalı.
 */
export const STORE_FREE_LISTINGS: Record<StoreTier, number> = {
  NONE: 250,
  STARTER: 250,
  BASIC: 1000,
  PREMIUM: 10000,
  ANCHOR: 25000,
  ENTERPRISE: 100000,
};

export const STORE_TIER_LABEL_TR: Record<StoreTier, string> = {
  NONE: "Mağaza paketi yok",
  STARTER: "Starter",
  BASIC: "Basic",
  PREMIUM: "Premium",
  ANCHOR: "Anchor",
  ENTERPRISE: "Enterprise",
};

export const STORE_TABLE_DISCLAIMER_TR = "eBay'in yayımladığı liste, değişebilir";

const DAYS_PER_MONTH = 30;

const subscriptionSchema = z
  .object({
    subscriptionType: z.string().optional(),
    subscriptionLevel: z.string().optional(),
  })
  .passthrough();

const responseSchema = z.object({ subscriptions: z.array(subscriptionSchema).optional() }).passthrough();

/** eBay'in seviye adını (ör. "Featured" = eski Basic) paket kademesine çevirir; tanınmazsa null. */
export function tierFromLevel(level: string | undefined | null): StoreTier | null {
  const l = (level ?? "").trim().toLowerCase();
  if (!l) return null;
  if (l.includes("starter")) return "STARTER";
  if (l.includes("basic") || l.includes("featured")) return "BASIC";
  if (l.includes("premium")) return "PREMIUM";
  if (l.includes("anchor")) return "ANCHOR";
  if (l.includes("enterprise")) return "ENTERPRISE";
  return null;
}

/**
 * getSubscription yanıtını paket kademesine çevirir (saf, savunmacı).
 *  - şekil bozuk → null; STORE_PLAN yok (boş liste) → NONE; seviye tanınmıyor → null.
 */
export function parseStoreSubscription(raw: unknown): StoreTier | null {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) return null;
  const subs = parsed.data.subscriptions ?? [];
  const store = subs.find((s) => (s.subscriptionType ?? "").toUpperCase() === "STORE_PLAN");
  if (!store) return "NONE";
  return tierFromLevel(store.subscriptionLevel);
}

export interface StoreTierResult {
  tier: StoreTier;
  freeListings: number;
}

/** Ağ çağrısı yapan minimum arayüz (EbayClient.get ile uyumlu; testte sahte verilir). */
export interface SubscriptionFetcher {
  get<T>(path: string): Promise<T>;
}

const SUBSCRIPTION_PATH = "/sell/account/v1/subscription";

/** Paketi eBay'den okur. Hata/bilinmeyen yanıt → null (çağıran eski değeri korur). */
export async function fetchStoreTier(client: SubscriptionFetcher): Promise<StoreTierResult | null> {
  try {
    const tier = parseStoreSubscription(await client.get<unknown>(SUBSCRIPTION_PATH));
    return tier ? { tier, freeListings: STORE_FREE_LISTINGS[tier] } : null;
  } catch (err) {
    console.warn("[store-subscription] okunamadı:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Okunan paketin EbayAccount alanları. */
export function storeTierData({ tier, freeListings }: StoreTierResult) {
  return { ebayStoreTier: tier, ebayFreeListings: freeListings, storeTierCheckedAt: new Date() };
}

/** Kayıtlı string'i güvenle kademeye çevirir (DB'den gelen değer). */
export function asStoreTier(value: string | null | undefined): StoreTier | null {
  return STORE_TIER_ORDER.find((t) => t === value) ?? null;
}

export interface SubscriptionAdvice {
  /** Günlük hedefin aylık karşılığı (günde X × 30). */
  monthly: number;
  freeListings: number;
  /** Ücretsiz hakkı aşan ilan sayısı (0 = yetiyor). */
  overBy: number;
  /** Hedefi ücretsiz karşılayan en küçük paket (mevcut yetiyorsa mevcut). */
  sufficientTier: StoreTier | null;
  textTr: string;
}

/**
 * "Günde X ilan ayda ~Y eder; paketin ayda Z ücretsiz ilan veriyor; aşan için ekleme ücreti" metni (saf).
 * Tamamen bilgilendirme — satın alma/yükseltme yapılmaz.
 */
export function storeSubscriptionAdvice(dailyTarget: number, tier: StoreTier | null, freeListings: number | null): SubscriptionAdvice | null {
  if (!Number.isFinite(dailyTarget) || dailyTarget <= 0) return null;
  const monthly = Math.round(dailyTarget * DAYS_PER_MONTH);
  const free = freeListings ?? (tier ? STORE_FREE_LISTINGS[tier] : null);
  if (free === null) return null;
  const overBy = Math.max(0, monthly - free);
  const sufficientTier = STORE_TIER_ORDER.find((t) => STORE_FREE_LISTINGS[t] >= monthly) ?? null;

  const fmt = (n: number) => n.toLocaleString("tr-TR");
  const tierName = tier ? STORE_TIER_LABEL_TR[tier] : "paketin";
  let text = `Günde ${fmt(dailyTarget)} ilan ayda ~${fmt(monthly)} eder; ${tierName} ayda ${fmt(free)} ücretsiz ilan veriyor`;
  if (overBy === 0) {
    text += " — yetiyor.";
  } else {
    text += `; aşan ~${fmt(overBy)} ilan için eBay ekleme ücreti alır.`;
    if (sufficientTier) {
      const name = sufficientTier === "NONE" ? "paketsiz hesap" : `${STORE_TIER_LABEL_TR[sufficientTier]} paketi`;
      text += ` Bu hızı ücretsiz karşılayan en küçük seçenek: ${name} (ayda ${fmt(STORE_FREE_LISTINGS[sufficientTier])}).`;
    }
  }
  return { monthly, freeListings: free, overBy, sufficientTier, textTr: text };
}
