// Önerilen günlük yükleme planı — eBay'in mağazaya verdiği satış limitine göre (SAF: ağ/DB yok).
//
// eBay yeni/küçük mağazalara aylık adet + tutar limiti koyar (Sell Account API /privilege).
// Limite çarpan satıcı yeni ilan açamaz; bu yüzden otomatik yüklemenin günlük hızı
// limite göre ayarlanır. Satıcı isterse elle değiştirir (EbayAccount.dailyUploadLimit).
import { isLimitPaused } from "@/lib/ebay/limit-pause";
import type { Prisma } from "@prisma/client";

/** eBay'e çıkamadan düşen ilan (stok bitti, VeRO, yayın hatası): günlük adede sayılmaz, yerine yenisi yüklenir. */
export const DROPPED_BEFORE_PUBLISH_WHERE = {
  ebayListingId: null,
  OR: [{ status: "paused" }, { lastEbayError: { not: null } }],
} satisfies Prisma.ListingWhereInput;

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

export interface UploadPlanInput extends LimitUsageInput {
  feedbackScore: number | null;
  /** eBay'e kayıt olalı kaç gün oldu (null = bilinmiyor). */
  accountAgeDays: number | null;
  /** Takvim ayı hesabı için "şimdi" (testte sabitlenir). */
  now?: Date;
}

/** Hangi limit önce doluyor: adet mi, tutar mı (bilinmiyorsa null). */
export type LimitBinding = "qty" | "amount" | null;

export interface UploadPlan {
  /** Günlük önerilen ürün sayısı (0 = bugün yükleme önerilmez). */
  daily: number;
  tier: UploadTier;
  /** Arayüzde gösterilen kısa Türkçe açıklama. */
  reasonTr: string;
  /** Ürün başına ortalama tutar tavanı ipucu (limitAmount / limitQty). */
  maxItemPriceHint: number | null;
  /** Hangi limit önce doluyor (tutar bağlayıcıysa arayüz uyarı gösterir). */
  binding: LimitBinding;
  /** Takvim ayının kalan günlerine göre günlük üst sınır (limit bilinmiyorsa null). */
  monthlyCap: number | null;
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

/**
 * eBay limitine SAYILMAYAN ilan durumları: kapanmış ve henüz eBay'e gitmemiş (onay bekleyen) ilanlar.
 * (Münhasırlık/ASIN rezervasyonu ve günlük tavan için onay bekleyenler yine sayılır — bkz. worker.)
 */
export const UNCOUNTED_LISTING_STATUSES = ["ended", "pending_approval"] as const;

/** İçinde bulunulan takvim ayında (UTC) bugün DAHİL kalan gün sayısı (≥1). */
export function daysLeftInMonth(now: Date = new Date()): number {
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  return Math.max(1, daysInMonth - now.getUTCDate() + 1);
}

/** Yayındaki bir ilan eBay'de kaç adet tutar (repricer.determineQty: stokta → 1). eBay limiti ilanı değil ADEDİ sayar. */
export const QTY_PER_LISTING = 1;

export interface LimitUsageInput {
  /** eBay'in aylık limitleri (adet / tutar); null = okunmadı ya da sınırsız. */
  limitQty: number | null;
  limitAmount?: number | null;
  /** eBay'in son bildirdiği KALAN adet / tutar (günde bir okunur). */
  limitQtyLeft?: number | null;
  limitAmountLeft?: number | null;
  /** Limite sayılan ilan sayısı. */
  activeListings: number;
  /** Bu ilanların toplam stok adedi; verilmezse ilan × QTY_PER_LISTING. */
  listedQty?: number | null;
  avgEbayPrice?: number | null;
  /** Kalan okunduktan sonra açılmış olabilecek ilanlar (bugün yüklenenler). */
  uploadedToday?: number;
}

/** Limitin ne kadarı dolu: eBay'in sayısı + bugün açılanlar; kendi ilanlarımızdan hesaplanan daha büyükse o (temkinli). */
export function usedSellingLimit(s: LimitUsageInput): { qty: number; amount: number } {
  const price = s.avgEbayPrice ?? 0;
  const listed = s.listedQty ?? s.activeListings * QTY_PER_LISTING;
  const newQty = (s.uploadedToday ?? 0) * QTY_PER_LISTING;
  const used = (limit: number | null | undefined, left: number | null | undefined, added: number) =>
    limit != null && left != null ? Math.max(0, limit - left) + added : 0;
  return {
    qty: Math.max(listed, used(s.limitQty, s.limitQtyLeft, newQty)),
    amount: Math.max(listed * price, used(s.limitAmount, s.limitAmountLeft, newQty * price)),
  };
}

/**
 * eBay'in adet ve tutar limitini İLAN sayısına çevirir (saf). Odası daha az olan "bağlayıcı"dır.
 * `qty` = limit kaç ilana yeter, `used` = bunun kaç ilanlığı dolu; ikisi de bilinmiyorsa qty null.
 */
export function limitInListings(s: LimitUsageInput): { qty: number | null; used: number; binding: LimitBinding } {
  const usedNow = usedSellingLimit(s);
  const perListing = (s.avgEbayPrice ?? 0) * QTY_PER_LISTING;
  const options: { qty: number; used: number; binding: "qty" | "amount" }[] = [];
  if (s.limitQty !== null && Number.isFinite(s.limitQty) && s.limitQty > 0) {
    options.push({ qty: s.limitQty / QTY_PER_LISTING, used: usedNow.qty / QTY_PER_LISTING, binding: "qty" });
  }
  if (s.limitAmount != null && s.limitAmount > 0 && perListing > 0) {
    options.push({ qty: s.limitAmount / perListing, used: usedNow.amount / perListing, binding: "amount" });
  }
  if (options.length === 0) return { qty: null, used: s.activeListings, binding: null };
  const room = (o: { qty: number; used: number }) => o.qty * LIMIT_PAUSE_RATIO - o.used;
  return options.reduce((a, b) => (room(b) < room(a) ? b : a));
}

/** Kalan aylık oda (ilan): limit×0.9 − aktif ilan; negatif olamaz. */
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
  return limitQty === null ? "eBay limitin okunamadı" : `eBay limitin yaklaşık ${Math.floor(limitQty)} ilana yetiyor`;
}

export function recommendUploadPlan(input: UploadPlanInput): UploadPlan {
  const { limitAmount, feedbackScore, accountAgeDays, activeListings } = input;
  // Bundan sonrası İLAN cinsinden: adet ve tutar limitinden hangisi önce doluyorsa o
  const eff = limitInListings(input);
  const limitQty = eff.qty;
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
  // Takvim ayı: eBay limitleri AYLIKTIR → kalan oda ayın kalan gününe bölünür
  // (ceil; oda ≥1 ise taban 1). Sonuç = min(eski öneri, takvim sınırı).
  let roomCapped = false;
  let monthlyCap: number | null = null;
  if (limitQty !== null && limitQty > 0) {
    const room = remainingMonthlyRoom(limitQty, eff.used);
    const maxByRoom = Math.max(Math.floor(room / DAYS_PER_MONTH), room >= 1 ? 1 : 0);
    monthlyCap = room >= 1 ? Math.max(1, Math.ceil(room / daysLeftInMonth(input.now))) : 0;
    const roomLimit = Math.min(maxByRoom, monthlyCap);
    if (roomLimit < daily) {
      daily = roomLimit;
      roomCapped = true;
    }
  }

  const maxItemPriceHint =
    limitAmount != null && limitQty !== null && limitAmount > 0 && limitQty > 0
      ? Math.round((limitAmount / (limitQty * QTY_PER_LISTING)) * 100) / 100
      : null;

  return {
    daily,
    tier: base.tier,
    reasonTr: buildReason({ limitQty, daily, isNew, roomCapped, activeListings, binding: eff.binding }),
    maxItemPriceHint,
    binding: eff.binding,
    monthlyCap,
  };
}

function buildReason(p: {
  limitQty: number | null;
  daily: number;
  isNew: boolean;
  roomCapped: boolean;
  activeListings: number;
  binding: LimitBinding;
}): string {
  if (p.daily === 0) {
    return `${limitText(p.limitQty)}, ${p.activeListings} ilan açık — limitin dolmak üzere, yeni ürün yüklemeyi şimdilik durduruyoruz`;
  }
  const lead = p.isNew ? `Yeni mağaza, ${limitText(p.limitQty)}` : limitText(p.limitQty);
  const tail = p.roomCapped ? " (kalan aylık limitine göre)" : "";
  const amountNote = p.binding === "amount" ? " — tutar limitin adet limitinden önce doluyor" : "";
  return `${lead} — günde ${p.daily} ürün öneriyoruz${tail}${amountNote}`;
}

/**
 * Mağaza için etkin günlük yükleme tavanı (saf):
 * elle verilen → öneri → kullanıcının genel ayarı.
 */
export function effectiveDailyCap(
  account: {
    dailyUploadLimit: number | null;
    recommendedDailyUpload: number | null;
    /** Hesap Kalkanı modu (normal | careful | paused); verilmezse normal. */
    shieldMode?: string | null;
  },
  userDailyLimit: number
): { cap: number; source: "manual" | "recommended" | "user"; shielded: boolean } {
  let base: { cap: number; source: "manual" | "recommended" | "user" };
  if (account.dailyUploadLimit !== null) base = { cap: account.dailyUploadLimit, source: "manual" };
  else if (account.recommendedDailyUpload !== null) base = { cap: account.recommendedDailyUpload, source: "recommended" };
  else base = { cap: userDailyLimit, source: "user" };

  const shielded = isShieldActive(account.shieldMode);
  return { cap: applyShield(base.cap, account.shieldMode), source: base.source, shielded };
}

/** Hesap Kalkanı yükleme hızını kısıyor mu? (careful veya paused) */
export function isShieldActive(mode: string | null | undefined): boolean {
  return mode === "careful" || mode === "paused";
}

/**
 * Hesap Kalkanı tavan düzeltmesi (saf): careful → yarısı (aşağı yuvarlanır), paused → 0.
 * Bilinmeyen/boş mod "normal" sayılır.
 */
export function applyShield(cap: number, mode: string | null | undefined): number {
  if (mode === "paused") return 0;
  if (mode === "careful") return Math.floor(Math.max(0, cap) / 2);
  return cap;
}

/**
 * Bir mağazaya bu çalıştırmada en fazla kaç yeni ürün gidebilir (saf):
 * paket/deneme kotası, günlük tavandan kalan ve eBay limit odasının EN KÜÇÜĞÜ.
 * `dailyRemaining` sonsuz verilirse (kullanıcı ortak havuzu) günlük tavan uygulanmaz.
 */
export function accountUploadQuota(p: LimitUsageInput & {
  storeRemaining: number;
  dailyRemaining: number;
  /** Hesap Kalkanı: paused → hiçbir koşulda yükleme yok (ortak havuzdan bile). */
  shieldMode?: string | null;
  /** eBay aylık tutar limiti doldu (25002): bu tarihe kadar yükleme yok. */
  limitPausedUntil?: Date | null;
}): number {
  if (p.shieldMode === "paused" || isLimitPaused(p.limitPausedUntil)) return 0;
  const eff = limitInListings(p);
  const byRoom = maxUploadsByRoom(eff.qty, eff.used);
  return Math.max(0, Math.min(p.storeRemaining, p.dailyRemaining, byRoom));
}

/**
 * `total` adedi, her birinin üst sınırı `caps[i]` olan mağazalara EŞİT paylaştırır (saf).
 * Küçük sınırlı mağazanın artanı diğerlerine dağıtılır; toplam asla total'i aşmaz.
 */
export function allocateEvenly(caps: readonly number[], total: number): number[] {
  const out = caps.map(() => 0);
  let left = Math.max(0, Math.floor(total));
  let open = caps.map((_, i) => i).filter((i) => caps[i] > 0);
  while (left > 0 && open.length > 0) {
    const share = Math.max(1, Math.floor(left / open.length));
    const next: number[] = [];
    for (const i of open) {
      if (left <= 0) break;
      const give = Math.min(share, caps[i] - out[i], left);
      out[i] += give;
      left -= give;
      if (out[i] < caps[i]) next.push(i);
    }
    open = next;
  }
  return out;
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
