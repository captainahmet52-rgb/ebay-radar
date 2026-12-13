/**
 * Mağaza başına erişim/yaşam döngüsü kuralları.
 *
 * Akış:
 *   Bağlanma → 7 gün ücretsiz DENEME (50 ürün limiti), mağaza aktif
 *   Deneme bitince → otomatik DONDUR (paket al uyarısı)
 *   Paket alınca → +30 gün ÜCRETLİ aktif
 *   Paket süresi bitince → tekrar DONDUR
 */

export const STORE_TRIAL_DAYS = 7;
export const STORE_TRIAL_PRODUCT_LIMIT = 50;
export const STORE_SUBSCRIPTION_DAYS = 30;

/** Admin "comp" (bedava süresiz) için kullanılan uzak gelecek tarihi (yıl 2099). */
export const ADMIN_COMP_UNTIL = new Date("2099-12-31T00:00:00.000Z");

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * DAY_MS);
}

export type StoreAccessState = "trial" | "active" | "frozen";

interface AccessInput {
  trialEndsAt: Date | null;
  paidUntil: Date | null;
}

/** Mağazanın güncel erişim durumu (ücretli > deneme > dondurulmuş). */
export function storeAccessState(acc: AccessInput, now: Date = new Date()): StoreAccessState {
  if (acc.paidUntil && acc.paidUntil.getTime() > now.getTime()) return "active";
  if (acc.trialEndsAt && acc.trialEndsAt.getTime() > now.getTime()) return "trial";
  return "frozen";
}

/** Mağaza otomasyona dahil mi? (deneme veya ücretli süre içinde) */
export function hasStoreAccess(acc: AccessInput, now: Date = new Date()): boolean {
  return storeAccessState(acc, now) !== "frozen";
}

/** Admin aktivasyon süresi: gün sayısı veya "comp" (süresiz hediye). */
export const ADMIN_DURATIONS = ["30", "90", "365", "comp"] as const;
export type AdminDuration = (typeof ADMIN_DURATIONS)[number];

/**
 * Admin aktivasyonunda yeni paidUntil.
 * - duration yok (ör. sadece paket değişikliği): geçerli bitiş korunur; yoksa 30 gün.
 * - gün sayısı: süresi dolmamışsa bitişe EKLENİR (kalan gün kaybolmaz), dolmuşsa bugünden.
 * - "comp": süresiz hediye (2099).
 */
export function adminPaidUntil(
  current: Date | null,
  duration: AdminDuration | undefined,
  now: Date = new Date()
): Date {
  if (duration === "comp") return ADMIN_COMP_UNTIL;

  const isCurrentValid = current !== null && current.getTime() > now.getTime();
  if (duration === undefined) {
    return isCurrentValid ? current : addDays(now, STORE_SUBSCRIPTION_DAYS);
  }

  const isComp = current !== null && current.getTime() >= ADMIN_COMP_UNTIL.getTime();
  const base = isCurrentValid && !isComp ? current : now;
  return addDays(base, Number(duration));
}

export interface PaidStoresSummary {
  hasPaidStore: boolean;
  isComp: boolean;
  paidUntil: Date | null;
  plan: string | null;
}

/**
 * Kullanıcının mağazaları arasında ücretli süresi devam eden en geç bitenin özeti
 * (üst banner / fiyat sayfası için). Süresiz hediye (comp) bitiş >= 2099 ile anlaşılır.
 */
export function summarizePaidStores(
  stores: { paidUntil: Date | null; plan: string | null }[],
  now: Date = new Date()
): PaidStoresSummary {
  const best = stores.reduce<{ paidUntil: Date | null; plan: string | null } | null>((acc, s) => {
    if (!s.paidUntil || s.paidUntil.getTime() <= now.getTime()) return acc;
    if (acc?.paidUntil && acc.paidUntil.getTime() >= s.paidUntil.getTime()) return acc;
    return s;
  }, null);

  if (!best?.paidUntil) return { hasPaidStore: false, isComp: false, paidUntil: null, plan: null };
  return {
    hasPaidStore: true,
    isComp: best.paidUntil.getTime() >= ADMIN_COMP_UNTIL.getTime(),
    paidUntil: best.paidUntil,
    plan: best.plan,
  };
}

/** Denemenin bitmesine kalan gün sayısı (0 = bitti). */
export function trialDaysLeft(trialEndsAt: Date | null, now: Date = new Date()): number {
  if (!trialEndsAt) return 0;
  return Math.max(0, Math.ceil((trialEndsAt.getTime() - now.getTime()) / DAY_MS));
}
