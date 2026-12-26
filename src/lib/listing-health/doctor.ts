// İlan Doktoru — SAF karar fonksiyonları (DB/ağ yok → birim testli).
//
// Fikir: ölü ilanı hemen kapatma; önce TEDAVİ et (başlık/özellik yenile, ince fiyat indirimi),
// iyileşmezse rotasyona adaylaştır. Rakipler yalnız izleyici sayısına bakıp kapatır; biz eBay'in
// gerçek ilan-başı gösterim/tıklama verisiyle teşhis koyarız.

import { computeSaleProfit } from "@/lib/repricer";

// ─── Eşikler (adlandırılmış sabitler) ──────────────────────────────────────────
/** Bu yaştan genç ilana dokunulmaz (eBay'in ilanı indekslemesi/öğrenmesi zaman alır). */
export const DOCTOR_MIN_AGE_DAYS = 7;
/** Aynı ilana iki tedavi arası bekleme. */
export const DOCTOR_COOLDOWN_DAYS = 7;
/** 30 günde bundan az gösterim = ilan aramada neredeyse görünmüyor. */
export const LOW_IMPRESSIONS_30D = 50;
/** Gösterim var ama tıklama oranı (%) bundan düşük = görsel/fiyat/başlık çekici değil. */
export const LOW_CTR_PCT = 0.5;
/** En fazla tedavi sayısı; sonrası rotasyon adayı. */
export const MAX_TREATMENT_ROUNDS = 2;
/** Fiyat dürtmesi: tek seferde %3 indirim. */
export const PRICE_NUDGE_PCT = 3;
/** Fiyat dürtmesinden sonra kalması gereken asgari NET kâr marjı (satış fiyatına oran). */
export const DOCTOR_MIN_NET_MARGIN = 0.05;

// ─── Günlük kotalar (AI maliyet koruması) ──────────────────────────────────────
export const SEO_PER_STORE_PER_DAY = 20;
export const PRICE_PER_STORE_PER_DAY = 100;
export const DEFAULT_GLOBAL_AI_CAP = 200;

export type DoctorDecision = "wait" | "seo_title" | "price_nudge" | "rotate_candidate" | "healthy";

export interface DiagnoseInput {
  ageDays: number;
  impressions30d: number | null;
  views30d: number | null;
  sales30d: number | null;
  ctrPct: number | null;
  watchCount: number | null;
  doctorRound: number;
  lastDoctorAt: Date | null;
  now: Date;
  rotationMinAgeDays: number;
  /** Uygulayıcı "bu ilana tedavi uygulanamıyor" derse (ör. fiyat tabanı) → rotasyon yoluna geç. */
  noTreatmentPossible?: boolean;
}

const DAY_MS = 24 * 3600 * 1000;

export function daysBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / DAY_MS;
}

/** Tıklama oranı: API değeri varsa o; yoksa görüntülenme/gösterim. Veri yoksa null. */
export function effectiveCtrPct(
  ctrPct: number | null,
  impressions: number | null,
  views: number | null
): number | null {
  if (ctrPct !== null) return ctrPct;
  if (impressions !== null && impressions > 0 && views !== null) return (views / impressions) * 100;
  return null;
}

export function diagnose(input: DiagnoseInput): DoctorDecision {
  const { impressions30d, sales30d, views30d } = input;
  // Trafik verisi henüz yok → karar verme
  if (impressions30d === null || sales30d === null) return "wait";
  if (input.ageDays < DOCTOR_MIN_AGE_DAYS) return "wait";
  if (input.lastDoctorAt && daysBetween(input.lastDoctorAt, input.now) < DOCTOR_COOLDOWN_DAYS) return "wait";
  // Satış varsa ilan çalışıyor
  if (sales30d > 0) return "healthy";

  const ctr = effectiveCtrPct(input.ctrPct, impressions30d, views30d);
  const lowImpressions = impressions30d < LOW_IMPRESSIONS_30D;
  const lowCtr = !lowImpressions && ctr !== null && ctr < LOW_CTR_PCT;
  const viewsNoSales = (views30d ?? 0) > 0;
  if (!lowImpressions && !lowCtr && !viewsNoSales) return "healthy";

  const canTreat = !input.noTreatmentPossible && input.doctorRound < MAX_TREATMENT_ROUNDS;
  if (canTreat) {
    // İlk tedavi: aramada görünmüyorsa başlık/özellik; görünüyor ama tıklanmıyorsa fiyat.
    if (lowImpressions && input.doctorRound === 0) return "seo_title";
    return "price_nudge";
  }

  // Tedavi bitti / yapılamıyor → rotasyon adayı (yaş + izleyici koşulu)
  const noWatchers = input.watchCount === null || input.watchCount === 0;
  if (input.ageDays >= input.rotationMinAgeDays && noWatchers) return "rotate_candidate";
  return "wait";
}

// ─── Fiyat dürtmesi ────────────────────────────────────────────────────────────

export interface NudgeInput {
  currentPrice: number;
  /** Ürün taban fiyatı (eBay para biriminde) — altına inilmez. */
  floorPrice: number | null;
  /** Kaynak maliyet, eBay para birimine çevrilmiş (çapraz tampon dahil). */
  costInEbayCurrency: number;
  commission: number;
  ebaySite: string;
  extraRate: number;
  minProfit?: number;
}

export type NudgePlan =
  | { ok: true; newPrice: number; newMarginPct: number }
  | { ok: false; reason: "floor" | "margin" | "invalid" };

/**
 * %3 indirimli yeni fiyat; taban veya asgari net marj çiğneniyorsa ok:false.
 * newMarginPct (yüzde): yeni fiyatın NET marjı — Listing.marginPct'e yazılır ki repricer
 * bir sonraki taramada fiyatı geri YÜKSELTMESİN.
 */
export function planPriceNudge(input: NudgeInput): NudgePlan {
  if (!(input.currentPrice > 0) || !(input.costInEbayCurrency > 0)) return { ok: false, reason: "invalid" };
  const newPrice = Math.round(input.currentPrice * (1 - PRICE_NUDGE_PCT / 100) * 100) / 100;
  if (input.floorPrice !== null && newPrice < input.floorPrice) return { ok: false, reason: "floor" };
  const { netProfit } = computeSaleProfit(
    newPrice,
    input.costInEbayCurrency,
    input.commission,
    input.ebaySite,
    input.extraRate
  );
  const margin = netProfit / newPrice;
  if (margin < DOCTOR_MIN_NET_MARGIN || netProfit < (input.minProfit ?? 0)) return { ok: false, reason: "margin" };
  return { ok: true, newPrice, newMarginPct: Math.round(margin * 10000) / 100 };
}

// ─── Günlük kota hesabı ────────────────────────────────────────────────────────

export interface QuotaInput {
  storeSeoToday: number;
  storePriceToday: number;
  globalSeoToday: number;
  globalCap: number;
}

export interface QuotaLeft {
  seo: number;
  price: number;
}

export function remainingQuota(q: QuotaInput): QuotaLeft {
  const seoStore = Math.max(0, SEO_PER_STORE_PER_DAY - q.storeSeoToday);
  const seoGlobal = Math.max(0, q.globalCap - q.globalSeoToday);
  return {
    seo: Math.min(seoStore, seoGlobal),
    price: Math.max(0, PRICE_PER_STORE_PER_DAY - q.storePriceToday),
  };
}

/** DOCTOR_DAILY_AI_CAP env'i (varsayılan 200); geçersiz/negatif değer varsayılana düşer. */
export function globalAiCapFromEnv(raw: string | undefined): number {
  if (raw === undefined || raw === "") return DEFAULT_GLOBAL_AI_CAP;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_GLOBAL_AI_CAP;
}

/** Başlık: en fazla 80 karakter, kelime ortasından kesmez; boş/çok kısa ise null. */
export function sanitizeTitle(title: string, max = 80): string | null {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length < 10) return null;
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}
