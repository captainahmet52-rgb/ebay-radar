// Önerilen günlük yükleme planı — eBay'in mağazaya verdiği satış limitine göre (SAF: ağ/DB yok).
//
// eBay yeni/küçük mağazalara aylık adet + tutar limiti koyar (Sell Account API /privilege).
// Limite çarpan satıcı yeni ilan açamaz; bu yüzden otomatik yüklemenin günlük hızı
// limite göre ayarlanır. Satıcı isterse elle değiştirir (EbayAccount.dailyUploadLimit).

/** Aylık adet limitine göre taban günlük yükleme (satır: üst sınır → günlük). */
const BASE_TABLE: readonly { maxQty: number; daily: number; tier: UploadTier }[] = [
  { maxQty: 50, daily: 3, tier: "tiny" },
  { maxQty: 250, daily: 8, tier: "small" },
  { maxQty: 1000, daily: 20, tier: "medium" },
];
const LARGE_DAILY = 40;

/** Yeni hesap eşikleri: bu değerlerin altındaki hesaplara düşük tavan uygulanır. */
export const NEW_ACCOUNT_MIN_FEEDBACK = 10;
export const NEW_ACCOUNT_MIN_AGE_DAYS = 90;
/** Yeni hesap tavanı: limit ≤50 → 3, limit ≤250 → 5. */
const NEW_ACCOUNT_CAP_TINY = 3;
const NEW_ACCOUNT_CAP_SMALL = 5;

/** Aylık limitin bu kadarı dolunca yükleme durur ve satıcıya haber verilir. */
export const LIMIT_PAUSE_RATIO = 0.9;
const MS_PER_DAY = 24 * 3600 * 1000;
/** Aylık oda hesabında ay uzunluğu. */
const DAYS_PER_MONTH = 30;

/** Kayıt tarihinden bugüne gün sayısı (saf). Bilinmiyorsa null. */
export function accountAgeDays(registeredAt: Date | null, now: Date = new Date()): number | null {
  if (!registeredAt) return null;
  return Math.max(0, Math.floor((now.getTime() - registeredAt.getTime()) / MS_PER_DAY));
}

export type UploadTier = "unknown" | "tiny" | "small" | "medium" | "large";

export interface UploadPlanInput {
  /** Aylık adet limiti (null = okunamadı). */
  limitQty: number | null;
  /** Aylık tutar limiti (para birimi hesabın pazarına göre). */
  limitAmount: number | null;
  feedbackScore: number | null;
  /** eBay'e kayıt olalı kaç gün oldu (null = bilinmiyor). */
  accountAgeDays: number | null;
  /** Bizim DB'deki aktif (bitmemiş) ilan sayısı. */
  activeListings: number;
}

export interface UploadPlan {
  /** Günlük önerilen ürün sayısı (0 = bugün yükleme önerilmez). */
  daily: number;
  tier: UploadTier;
  /** Arayüzde gösterilen kısa Türkçe açıklama. */
  reasonTr: string;
  /** Ürün başına ortalama tutar tavanı ipucu (limitAmount / limitQty). */
  maxItemPriceHint: number | null;
}

function baseFor(limitQty: number | null): { daily: number; tier: UploadTier } {
  if (limitQty === null || !Number.isFinite(limitQty) || limitQty <= 0) return { daily: 3, tier: "unknown" };
  const row = BASE_TABLE.find((r) => limitQty <= r.maxQty);
  return row ? { daily: row.daily, tier: row.tier } : { daily: LARGE_DAILY, tier: "large" };
}

/** Hesap yeni mi? (geri bildirim < 10 veya 90 günden genç). Bilinmeyen değer "yeni" saymaz. */
export function isNewAccount(feedbackScore: number | null, accountAgeDays: number | null): boolean {
  const lowFeedback = feedbackScore !== null && feedbackScore < NEW_ACCOUNT_MIN_FEEDBACK;
  const young = accountAgeDays !== null && accountAgeDays < NEW_ACCOUNT_MIN_AGE_DAYS;
  return lowFeedback || young;
}

/** Kalan aylık oda (adet): limit×0.9 − aktif ilan; negatif olamaz. */
export function remainingMonthlyRoom(limitQty: number, activeListings: number): number {
  return Math.max(0, limitQty * LIMIT_PAUSE_RATIO - activeListings);
}

/** Bu mağazaya limit aşılmadan en fazla kaç yeni ilan daha açılabilir (limit bilinmiyorsa sınırsız). */
export function maxUploadsByRoom(limitQty: number | null, activeListings: number): number {
  if (limitQty === null || limitQty <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, Math.floor(remainingMonthlyRoom(limitQty, activeListings)));
}

/** Aktif ilan sayısı limitin %90'ına ulaştı mı? (saf) Limit bilinmiyorsa false. */
export function isNearSellingLimit(limitQty: number | null, activeListings: number): boolean {
  if (limitQty === null || limitQty <= 0) return false;
  return activeListings >= limitQty * LIMIT_PAUSE_RATIO;
}

function limitText(limitQty: number | null): string {
  return limitQty === null ? "eBay limitin okunamadı" : `eBay limitin ${limitQty} ürün`;
}

export function recommendUploadPlan(input: UploadPlanInput): UploadPlan {
  const { limitQty, limitAmount, feedbackScore, accountAgeDays, activeListings } = input;
  const base = baseFor(limitQty);
  let daily = base.daily;

  // Yeni hesap: düşük limitli hesaplarda ek tavan (≤50 → 3, ≤250 → 5)
  const isNew = isNewAccount(feedbackScore, accountAgeDays);
  if (isNew) {
    if (base.tier === "unknown" || base.tier === "tiny") daily = Math.min(daily, NEW_ACCOUNT_CAP_TINY);
    else if (base.tier === "small") daily = Math.min(daily, NEW_ACCOUNT_CAP_SMALL);
  }

  // Kalan aylık odaya sığmayan hız önerilmez: daily × 30 ≤ max(0, limit×0.9 − aktif).
  // İstisna: oda en az 1 ilanlıksa taban 1'dir (yoksa limit ≤33 olan yeni satıcı hiç yükleyemezdi);
  // gerçek koruma worker'da — mağaza başına kalan oda (maxUploadsByRoom) ayrıca uygulanır.
  let roomCapped = false;
  if (limitQty !== null && limitQty > 0) {
    const room = remainingMonthlyRoom(limitQty, activeListings);
    const maxByRoom = Math.max(Math.floor(room / DAYS_PER_MONTH), room >= 1 ? 1 : 0);
    if (maxByRoom < daily) {
      daily = maxByRoom;
      roomCapped = true;
    }
  }

  const maxItemPriceHint =
    limitAmount !== null && limitQty !== null && limitAmount > 0 && limitQty > 0
      ? Math.round((limitAmount / limitQty) * 100) / 100
      : null;

  return { daily, tier: base.tier, reasonTr: buildReason({ limitQty, daily, isNew, roomCapped, activeListings }), maxItemPriceHint };
}

function buildReason(p: {
  limitQty: number | null;
  daily: number;
  isNew: boolean;
  roomCapped: boolean;
  activeListings: number;
}): string {
  if (p.daily === 0) {
    return `${limitText(p.limitQty)}, ${p.activeListings} ilan açık — limitin dolmak üzere, yeni ürün yüklemeyi şimdilik durduruyoruz`;
  }
  const lead = p.isNew ? `Yeni mağaza, ${limitText(p.limitQty)}` : limitText(p.limitQty);
  const tail = p.roomCapped ? " (kalan aylık limitine göre)" : "";
  return `${lead} — günde ${p.daily} ürün öneriyoruz${tail}`;
}

/**
 * Mağaza için etkin günlük yükleme tavanı (saf):
 * elle verilen → öneri → kullanıcının genel ayarı.
 */
export function effectiveDailyCap(
  account: { dailyUploadLimit: number | null; recommendedDailyUpload: number | null },
  userDailyLimit: number
): { cap: number; source: "manual" | "recommended" | "user" } {
  if (account.dailyUploadLimit !== null) return { cap: account.dailyUploadLimit, source: "manual" };
  if (account.recommendedDailyUpload !== null) return { cap: account.recommendedDailyUpload, source: "recommended" };
  return { cap: userDailyLimit, source: "user" };
}

/**
 * Bir mağazaya bu çalıştırmada en fazla kaç yeni ürün gidebilir (saf):
 * paket/deneme kotası, günlük tavandan kalan ve eBay limit odasının EN KÜÇÜĞÜ.
 * `dailyRemaining` sonsuz verilirse (kullanıcı ortak havuzu) günlük tavan uygulanmaz.
 */
export function accountUploadQuota(p: {
  storeRemaining: number;
  dailyRemaining: number;
  limitQty: number | null;
  activeListings: number;
}): number {
  const byRoom = maxUploadsByRoom(p.limitQty, p.activeListings);
  return Math.max(0, Math.min(p.storeRemaining, p.dailyRemaining, byRoom));
}

// ─── Arayüz metni (saf) ───────────────────────────────────────────────────────

const CURRENCY_SYMBOL: Record<string, string> = { USD: "$", GBP: "£", EUR: "€", AUD: "A$" };

/** Para birimi simgesiyle tutar: formatMoneyTr(2.5, "USD") → "$2,5". */
export function formatMoneyTr(amount: number, currency: string | null): string {
  const sym = currency ? (CURRENCY_SYMBOL[currency] ?? `${currency} `) : "$";
  return `${sym}${amount.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

/** "eBay limitin 50 ürün / $2.500" — tutar yoksa yalnız adet. Limit hiç yoksa null. */
export function limitSummaryTr(
  limitQty: number | null,
  limitAmount: number | null,
  currency: string | null
): string | null {
  if (limitQty === null && limitAmount === null) return null;
  const parts: string[] = [];
  if (limitQty !== null) parts.push(`${limitQty.toLocaleString("tr-TR")} ürün`);
  if (limitAmount !== null) {
    const sym = currency ? (CURRENCY_SYMBOL[currency] ?? `${currency} `) : "$";
    parts.push(`${sym}${Math.round(limitAmount).toLocaleString("tr-TR")}`);
  }
  return `eBay limitin ${parts.join(" / ")}`;
}

/**
 * Mağaza kartlarında gösterilen tek satır öneri (saf):
 * "Önerilen: günde 3 ürün (eBay limitin 50 ürün / $2.500)".
 * Limit henüz okunmadıysa (recommendedDailyUpload yok) null döner.
 */
export function recommendationLineTr(a: {
  recommendedDailyUpload: number | null;
  sellingLimitQty: number | null;
  sellingLimitAmount: number | null;
  sellingLimitCurrency: string | null;
}): string | null {
  if (a.recommendedDailyUpload === null) return null;
  const limit = limitSummaryTr(a.sellingLimitQty, a.sellingLimitAmount, a.sellingLimitCurrency);
  const base = `Önerilen: günde ${a.recommendedDailyUpload} ürün`;
  return limit ? `${base} (${limit})` : base;
}
