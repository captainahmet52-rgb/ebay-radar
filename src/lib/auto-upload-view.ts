// Oto-yükleme sayfasının SAF yardımcıları (ağ/DB yok; testleri tests/auto-upload-view.test.ts).
//
// Sayfadaki cümleler gerçek ayarlardan üretilir ve arka ucun gerçekte yaptığını anlatır:
//  - zamanlama: worker saatte bir "nabız" atar, kullanıcının sıklığına göre eler
//    (lib/auto-upload-schedule.ts, worker/scheduler.ts);
//  - örnek fiyat: listeleme fiyatı repricer ile AYNI formülden çıkar (ebayPriceForAmazon).

import { DEFAULT_EBAY_FEE_RATE, resolveEbayMarketplace } from "@/lib/ebay-markets";
import { resolveExtraCosts, type IntlCostSettings } from "@/lib/cross-market";
import { isNearSellingLimit } from "@/lib/ebay/upload-plan";
import { ebayPriceForAmazon, type PricingParams } from "@/lib/ebay/upload-strategy";
import type { MarginTier } from "@/lib/margin-tiers";

// ─── Zamanlama ───────────────────────────────────────────────────────────────

export const SCHEDULE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "every_2h", label: "Her 2 saatte bir" },
  { value: "every_4h", label: "Her 4 saatte bir" },
  { value: "every_6h", label: "Her 6 saatte bir" },
  { value: "every_12h", label: "Her 12 saatte bir" },
  { value: "daily", label: "Her gün" },
  { value: "weekly", label: "Haftada bir" },
  { value: "manual", label: "Sadece elle (Şimdi çalıştır)" },
];

const HOURLY_INTERVALS: Record<string, number> = { every_2h: 2, every_4h: 4, every_6h: 6, every_12h: 12 };

/** Saat seçici yalnız "her gün" / "haftada bir" için anlamlıdır (diğerlerinde saat kullanılmaz). */
export function needsHourPicker(schedule: string): boolean {
  return schedule === "daily" || schedule === "weekly";
}

function hh(hour: number): string {
  return `${String(Math.min(23, Math.max(0, Math.floor(hour)))).padStart(2, "0")}:00`;
}

/**
 * Zamanlamanın gerçek tempo ifadesi (küçük harfle başlar): "her gün 09:00'da", "2 saatte bir".
 * Elle modda (otomatik hiç çalışmaz) ve bilinmeyen değerde null.
 */
export function scheduleTempoTr(schedule: string, hour: number): string | null {
  const every = HOURLY_INTERVALS[schedule];
  if (every !== undefined) return `${every} saatte bir`;
  if (schedule === "daily") return `her gün ${hh(hour)}'da`;
  if (schedule === "weekly") return `haftada bir (${hh(hour)} civarı)`;
  return null;
}

export interface LastRun {
  status: string;
  productsUploaded: number;
  ranAt: string;
}

/** "15 Ara 09:00" — Türkiye saati (zamanlama saati de Türkiye saatidir). */
export function formatRunDate(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

/** Son çalışmanın tek cümlelik özeti. */
export function lastRunTr(last: LastRun | null): string {
  if (!last) return "Henüz çalışmadı.";
  const when = formatRunDate(last.ranAt);
  if (last.status === "failed") return `Son çalışma: ${when} · hata verdi (aşağıdaki geçmişe bak).`;
  if (last.productsUploaded > 0) return `Son çalışma: ${when} · ${last.productsUploaded} ürün yüklendi.`;
  return `Son çalışma: ${when} · yeni ürün yüklenmedi.`;
}

function upperFirstTr(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
}

/** Hero kartındaki düz durum cümlesi. */
export function heroStatusTr(p: { enabled: boolean; schedule: string; hour: number; lastRun: LastRun | null }): string {
  const tempo = scheduleTempoTr(p.schedule, p.hour);
  if (!p.enabled) {
    return tempo
      ? `Kapalı — başlatınca ${tempo} depodan mağazana ürün yüklenir.`
      : "Kapalı — başlatsan da zamanlama \"Sadece elle\" olduğu için ürünler yalnızca \"Şimdi çalıştır\" ile yüklenir.";
  }
  const lead = tempo
    ? `Açık — ${upperFirstTr(tempo)} depodan mağazana ürün yüklenir.`
    : "Açık — zamanlama \"Sadece elle\": ürünler yalnızca \"Şimdi çalıştır\"a bastığında yüklenir.";
  return `${lead} ${lastRunTr(p.lastRun)}`;
}

// ─── Pazar eşleştirme ────────────────────────────────────────────────────────

const SOURCE_MARKET_BY_EBAY_SITE: Record<string, string> = {
  EBAY_US: "US",
  EBAY_GB: "UK",
  EBAY_DE: "DE",
  EBAY_AU: "AU",
};

/** eBay pazarıyla aynı ülkedeki Amazon pazarı (US→US, GB→UK…). Bilinmiyorsa null. */
export function sourceMarketForEbaySite(ebaySite: string): string | null {
  return SOURCE_MARKET_BY_EBAY_SITE[ebaySite] ?? null;
}

/** Amazon pazarıyla aynı ülkedeki eBay pazarı. Bilinmiyorsa null. */
export function ebaySiteForSourceMarket(market: string): string | null {
  const hit = Object.entries(SOURCE_MARKET_BY_EBAY_SITE).find(([, m]) => m === market);
  return hit ? hit[0] : null;
}

const SOURCE_MARKET_CURRENCY: Record<string, string> = { US: "USD", UK: "GBP", DE: "EUR", AU: "AUD" };

// ─── Örnek fiyat satırı ──────────────────────────────────────────────────────

/** poll-product / upload-candidates ile aynı varsayılanlar (ürün başı komisyon bilinmediğinde). */
const EXAMPLE_COMMISSION = DEFAULT_EBAY_FEE_RATE;
const EXAMPLE_FALLBACK_MARGIN = 0.2;
const DEFAULT_EXAMPLE_COST = 20;

export interface ExampleInput extends IntlCostSettings {
  ebaySite: string;
  sourceMarket: string;
  /** Yüzde (ör. 30). 0 → worker gibi varsayılan %20. */
  marginPct: number;
  /** Örnek Amazon maliyeti (kaynak para biriminde). */
  amazonPrice?: number;
  marginTiers?: MarginTier[] | null;
  minProfit?: number;
  /** Yalnız reklamı gerçekten çalışan mağazada verilir (yüzde). */
  adRatePct?: number | null;
}

function money(n: number, symbol: string, decimals: number): string {
  const num = n.toLocaleString("tr-TR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${num} ${symbol}`;
}

/**
 * "20 $ ürün → 29,88 $ listelenir (eBay kesintisi dahil)". Gerçek fiyat motoruyla hesaplanır.
 * Kaynak ve eBay para birimi farklıysa kur istemci tarafında bilinmediğinden sayı uydurulmaz.
 */
export function examplePriceLineTr(i: ExampleInput): string {
  const marketplace = resolveEbayMarketplace(i.ebaySite);
  if (SOURCE_MARKET_CURRENCY[i.sourceMarket] !== marketplace.currency) {
    return "Amazon ve eBay para birimi farklı: listeleme fiyatı güncel kura göre hesaplanır; kur ve ek ücretler otomatik katılır.";
  }
  const extras = resolveExtraCosts(i, i.sourceMarket, i.ebaySite);
  const params: PricingParams = {
    marketplace,
    commission: EXAMPLE_COMMISSION,
    margin: i.marginPct > 0 ? i.marginPct / 100 : EXAMPLE_FALLBACK_MARGIN,
    extraRate: extras.extraRate + (i.adRatePct ?? 0) / 100,
    extraSourceFixed: extras.extraSourceFixed,
    ebayPerSource: 1,
    marginTiers: i.marginTiers,
    minProfit: i.minProfit,
  };
  const cost = i.amazonPrice ?? DEFAULT_EXAMPLE_COST;
  const price = ebayPriceForAmazon(cost, params);
  if (price === null) return "Bu kâr marjında fiyat hesaplanamıyor — marjı düşür.";
  return `${money(cost, marketplace.symbol, 0)} ürün → ${money(price, marketplace.symbol, 2)} listelenir (${i.adRatePct ? `eBay kesintisi ve %${i.adRatePct.toLocaleString("tr-TR")} reklam payı` : "eBay kesintisi"} dahil)`;
}

// ─── eBay aylık limit çubuğu ─────────────────────────────────────────────────

export interface LimitUsage {
  used: number;
  limit: number;
  /** 0–100 */
  pct: number;
  /** Aktif ilan limitin %90'ına ulaştı → worker bu mağazayı atlar. */
  nearLimit: boolean;
}

/** Aylık adet limitine göre doluluk; limit okunmadıysa null. */
export function monthlyLimitUsage(limitQty: number | null, activeListings: number): LimitUsage | null {
  if (limitQty === null || !Number.isFinite(limitQty) || limitQty <= 0) return null;
  const used = Math.max(0, activeListings);
  return {
    used,
    limit: limitQty,
    pct: Math.min(100, Math.round((used / limitQty) * 100)),
    nearLimit: isNearSellingLimit(limitQty, used),
  };
}

/** Ayın bugünü dahil kalan gün sayısı (yerel takvim). */
export function daysLeftInMonth(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
}

/** Listing durumunu Türkçe etikete çevirir; bilinmeyen durum korunur. */
export function listingStatusTr(status: string): string {
  const labels: Record<string, string> = {
    active: "Yayında", paused: "Duraklatıldı", pending_approval: "Onay bekliyor",
    ended: "Sona erdi", draft: "Taslak",
  };
  return labels[status] ?? status;
}

// ─── "Günde kaç ürün?" kartı görünümü ────────────────────────────────────────

export type DailyTargetMode = "no-store" | "auto" | "manual" | "fallback";

export interface DailyTargetInput {
  hasStore: boolean;
  /** Mağazanın elle değeri (null = öneriyi izle). */
  manual: number | null;
  /** eBay limitinden önerilen (null = limit henüz okunmadı). */
  recommended: number | null;
  /** Kullanıcının genel günlük limiti. */
  userLimit: number;
}

export interface DailyTargetView {
  mode: DailyTargetMode;
  /** Büyük punto gösterilecek sayı; mağaza yoksa null. */
  value: number | null;
  recommended: number | null;
}

/** Worker'ın okuma sırasıyla (elle → önerilen → genel limit) kartın hangi durumda olduğunu söyler. */
export function dailyTargetView(input: DailyTargetInput): DailyTargetView {
  const { hasStore, manual, recommended, userLimit } = input;
  if (!hasStore) return { mode: "no-store", value: null, recommended: null };
  if (manual !== null) return { mode: "manual", value: manual, recommended };
  if (recommended !== null) return { mode: "auto", value: recommended, recommended };
  return { mode: "fallback", value: userLimit, recommended: null };
}
