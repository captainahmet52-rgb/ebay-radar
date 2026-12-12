// eBay Sell Analytics API — İLAN BAZLI gerçek trafik + satıcı standartları.
//
// Rakipler "eBay ilan başına görüntülenme vermiyor" diyip yalnız izleyici (watcher)
// sayısına bakar. Gerçek: getTrafficReport, dimension=LISTING ile her ilan için
// gösterim (impression), görüntülenme (view), tıklama oranı ve satış (transaction) verir.
//
// DOĞRULANAN GERÇEKLER (eBay resmi dokümanı, 2026-12-12):
//  • GET /sell/analytics/v1/traffic_report
//    https://developer.ebay.com/api-docs/sell/analytics/resources/traffic_report/methods/getTrafficReport
//    - dimension: DAY | LISTING
//    - filter: listing_ids:{id1|id2|...}  (EN FAZLA 200 id), marketplace_ids:{EBAY_US},
//              date_range:[YYYYMMDD..YYYYMMDD]  (America/Los_Angeles; en çok 90 gün)
//    - metric: LISTING_IMPRESSION_TOTAL, LISTING_VIEWS_TOTAL, CLICK_THROUGH_RATE,
//              SALES_CONVERSION_RATE, TRANSACTION, ...
//    - yanıt: header.metrics[].key (sütun sırası) + records[].dimensionValues[0].value (= listingId)
//             + records[].metricValues[i].value; "applicable:false" = değer yok.
//    - yalnız son 90 günde aktif/satılmış (veya son 30 günde satılmamış) ilanlar döner.
//    - OAuth kapsamı: https://api.ebay.com/oauth/api_scope/sell.analytics.readonly
//  • GET /sell/analytics/v1/seller_standards_profile/{program}/{cycle}
//    https://developer.ebay.com/api-docs/sell/analytics/resources/seller_standards_profile/methods/getSellerStandardsProfile
//    - program: PROGRAM_US | PROGRAM_UK | PROGRAM_DE | PROGRAM_GLOBAL; cycle: CURRENT | PROJECTED
//    - yanıt: standardsLevel (TOP_RATED | ABOVE_STANDARD | BELOW_STANDARD) + metrics[]
//      (metricKey: DEFECTIVE_TRANSACTION_RATE, CLAIMS_SAF_RATE, SHIPPING_MISS_RATE,
//       VALID_TRACKING_UPLOADED_WITHIN_HANDLING_RATE ...; RATE tipinde value.value YÜZDE metindir)
//
// VARSAYIM (dokümanda birimi yazmıyor): CLICK_THROUGH_RATE yüzde mi kesir mi belirsiz →
// normalizeCtrPct() değeri views/impressions oranıyla çapraz kontrol edip yüzdeye çevirir.
//
// Güvenlik: token ASLA loglanmaz; yalnız sayı/oran saklanır (alıcı PII YOK).
// Bir mağazanın hatası fırlatılmaz — sonuç { ok:false, error } olarak döner.

import { z } from "zod";
import { getValidToken } from "@/lib/ebay/oauth";

export const TRAFFIC_IDS_PER_CALL = 200;
export const TRAFFIC_WINDOW_DAYS = 30;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 4;
const MAX_BACKOFF_MS = 15_000;

const TRAFFIC_METRICS = [
  "LISTING_IMPRESSION_TOTAL",
  "LISTING_VIEWS_TOTAL",
  "CLICK_THROUGH_RATE",
  "TRANSACTION",
] as const;

function apiBase(): string {
  return process.env.EBAY_SANDBOX === "true" ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Tipler ────────────────────────────────────────────────────────────────────

export interface TrafficRow {
  listingId: string;
  impressions: number;
  views: number;
  transactions: number;
  /** Yüzde (1.2 = %1,2); veri yoksa null. */
  ctrPct: number | null;
}

export interface AnalyticsResult<T> {
  ok: boolean;
  data: T;
  error?: string;
  /** 401/403 — hesap sell.analytics.readonly iznini vermemiş (yeniden bağlanmalı). */
  scopeMissing?: boolean;
}

export type SellerLevel = "TOP_RATED" | "ABOVE_STANDARD" | "BELOW_STANDARD";

/** DB'ye (EbayAccount.healthMetrics) yazılan, yalnız sayı içeren özet. */
export interface HealthMetrics {
  defectRatePct: number | null;
  defectCount: number | null;
  casesRatePct: number | null;
  casesCount: number | null;
  lateShipmentRatePct: number | null;
  lateShipmentCount: number | null;
  trackingRatePct: number | null;
  transactions: number | null;
  evaluationMonth: string | null;
}

export interface StandardsResult {
  level: SellerLevel | null;
  metrics: HealthMetrics;
}

// ─── Tarih yardımcıları ────────────────────────────────────────────────────────

/** America/Los_Angeles takvim günü → YYYYMMDD (eBay rapor saat dilimi). */
export function laDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return parts.replace(/-/g, "");
}

/** Son 30 gün: bitiş = DÜN (gelecek tarih 50018 hatası verir), başlangıç = bitiş − 29 gün. */
export function trafficDateRange(now: Date): { start: string; end: string } {
  const DAY = 24 * 3600 * 1000;
  const end = laDateKey(new Date(now.getTime() - DAY));
  const start = laDateKey(new Date(now.getTime() - DAY * TRAFFIC_WINDOW_DAYS));
  return { start, end };
}

// ─── URL üretimi (saf) ─────────────────────────────────────────────────────────

const VALID_TRAFFIC_MARKETS = new Set([
  "EBAY_US", "EBAY_GB", "EBAY_DE", "EBAY_AU", "EBAY_ES", "EBAY_FR", "EBAY_IT", "EBAY_MOTORS_US",
]);

/** Dokümandaki örnek gibi: { } [ ] kodlanır; : , | olduğu gibi kalır. */
function encodeFilter(raw: string): string {
  return encodeURIComponent(raw).replace(/%3A/gi, ":").replace(/%2C/gi, ",").replace(/%7C/gi, "|");
}

export function buildTrafficUrl(listingIds: string[], marketplace: string, range: { start: string; end: string }): string {
  if (listingIds.length === 0) throw new Error("listingIds boş");
  if (listingIds.length > TRAFFIC_IDS_PER_CALL) {
    throw new Error(`En fazla ${TRAFFIC_IDS_PER_CALL} ilan ID'si gönderilebilir`);
  }
  const ids = listingIds.filter((id) => /^\d{6,20}$/.test(id));
  if (ids.length === 0) throw new Error("Geçerli (sayısal) ilan ID'si yok");
  const parts = [`listing_ids:{${ids.join("|")}}`];
  if (VALID_TRAFFIC_MARKETS.has(marketplace)) parts.push(`marketplace_ids:{${marketplace}}`);
  parts.push(`date_range:[${range.start}..${range.end}]`);
  const qs = [
    "dimension=LISTING",
    `metric=${TRAFFIC_METRICS.join(",")}`,
    `filter=${encodeFilter(parts.join(","))}`,
  ].join("&");
  return `${apiBase()}/sell/analytics/v1/traffic_report?${qs}`;
}

// ─── Yanıt ayrıştırma (saf, savunmacı) ─────────────────────────────────────────

const ValueSchema = z.object({ value: z.unknown().optional(), applicable: z.boolean().optional() });
const TrafficReportSchema = z.object({
  header: z.object({ metrics: z.array(z.object({ key: z.string() })).default([]) }).default({ metrics: [] }),
  records: z
    .array(
      z.object({
        dimensionValues: z.array(ValueSchema).default([]),
        metricValues: z.array(ValueSchema).default([]),
      })
    )
    .default([]),
});

function num(v: z.infer<typeof ValueSchema> | undefined): number | null {
  if (!v || v.applicable === false) return null;
  const n = typeof v.value === "number" ? v.value : typeof v.value === "string" ? Number(v.value) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** API'nin CTR'ı yüzde mi kesir mi döndürdüğü belirsiz → views/impressions ile çapraz kontrol. */
export function normalizeCtrPct(apiCtr: number | null, impressions: number, views: number): number | null {
  const derived = impressions > 0 ? (views / impressions) * 100 : null;
  if (apiCtr === null) return derived === null ? null : Math.round(derived * 100) / 100;
  if (apiCtr <= 0) return 0;
  if (derived !== null && derived > 0) {
    // kesir ise (×100) türetilene daha yakın düşer
    if (Math.abs(apiCtr * 100 - derived) < Math.abs(apiCtr - derived)) {
      return Math.round(apiCtr * 100 * 100) / 100;
    }
  }
  return Math.round(apiCtr * 100) / 100;
}

export function parseTrafficReport(json: unknown): TrafficRow[] {
  const parsed = TrafficReportSchema.safeParse(json);
  if (!parsed.success) return [];
  const keys = parsed.data.header.metrics.map((m) => m.key.toUpperCase());
  const idx = (k: string) => keys.indexOf(k);
  const iImp = idx("LISTING_IMPRESSION_TOTAL");
  const iView = idx("LISTING_VIEWS_TOTAL");
  const iCtr = idx("CLICK_THROUGH_RATE");
  const iTx = idx("TRANSACTION");
  const rows: TrafficRow[] = [];
  for (const rec of parsed.data.records) {
    const dim = rec.dimensionValues[0]?.value;
    const listingId = typeof dim === "string" ? dim : typeof dim === "number" ? String(dim) : "";
    if (!/^\d{6,20}$/.test(listingId)) continue;
    const impressions = Math.max(0, Math.round(num(rec.metricValues[iImp]) ?? 0));
    const views = Math.max(0, Math.round(num(rec.metricValues[iView]) ?? 0));
    const transactions = Math.max(0, Math.round(num(rec.metricValues[iTx]) ?? 0));
    rows.push({
      listingId,
      impressions,
      views,
      transactions,
      ctrPct: normalizeCtrPct(num(rec.metricValues[iCtr]), impressions, views),
    });
  }
  return rows;
}

// ─── HTTP ──────────────────────────────────────────────────────────────────────

interface HttpOutcome {
  ok: boolean;
  status: number;
  json: unknown;
  error?: string;
}

/** GET + 20 sn zaman aşımı + 429/5xx'te Retry-After'a saygılı backoff. Token loglanmaz. */
async function getJson(url: string, token: string): Promise<HttpOutcome> {
  let lastError = "bilinmeyen hata";
  let lastStatus = 0;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      lastStatus = res.status;
      if (res.ok) {
        return { ok: true, status: res.status, json: await res.json().catch(() => null) };
      }
      const body = await res.text().catch(() => "");
      lastError = `HTTP ${res.status}: ${body.slice(0, 200)}`;
      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : 1000 * 2 ** attempt + Math.random() * 500;
        if (attempt < MAX_ATTEMPTS - 1) await sleep(Math.min(wait, MAX_BACKOFF_MS));
        continue;
      }
      return { ok: false, status: res.status, json: null, error: lastError };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt < MAX_ATTEMPTS - 1) await sleep(Math.min(1000 * 2 ** attempt, MAX_BACKOFF_MS));
    }
  }
  return { ok: false, status: lastStatus, json: null, error: lastError };
}

function isScopeError(status: number): boolean {
  return status === 401 || status === 403;
}

// ─── Trafik raporu ─────────────────────────────────────────────────────────────

/**
 * En fazla 200 ilan için son 30 günün trafiğini çeker. Hata fırlatmaz.
 * Listede olup yanıtta OLMAYAN ilan = eBay'de gösterim yok (çağıran sıfır sayar).
 */
export async function getTrafficReport(
  ebayAccountId: string,
  marketplace: string,
  listingIds: string[],
  now: Date = new Date()
): Promise<AnalyticsResult<TrafficRow[]>> {
  if (listingIds.length === 0) return { ok: true, data: [] };
  try {
    const token = await getValidToken(ebayAccountId);
    const url = buildTrafficUrl(listingIds, marketplace, trafficDateRange(now));
    const out = await getJson(url, token);
    if (!out.ok) {
      return { ok: false, data: [], error: out.error, scopeMissing: isScopeError(out.status) };
    }
    if (!looksLikeTrafficReport(out.json)) {
      return { ok: false, data: [], error: "Trafik raporu yanıtı okunamadı" };
    }
    return { ok: true, data: parseTrafficReport(out.json) };
  } catch (err) {
    return { ok: false, data: [], error: err instanceof Error ? err.message : String(err) };
  }
}

// ─── Satıcı standartları ───────────────────────────────────────────────────────

const StandardsSchema = z.object({
  standardsLevel: z.string().optional(),
  cycle: z.object({ evaluationMonth: z.string().optional() }).partial().optional(),
  metrics: z
    .array(
      z.object({
        metricKey: z.string(),
        value: z.unknown().optional(),
      })
    )
    .default([]),
});

export function programForMarketplace(marketplace: string): string {
  switch (marketplace) {
    case "EBAY_US":
    case "EBAY_MOTORS_US":
      return "PROGRAM_US";
    case "EBAY_GB":
      return "PROGRAM_UK";
    case "EBAY_DE":
      return "PROGRAM_DE";
    default:
      return "PROGRAM_GLOBAL";
  }
}

interface RateValue {
  pct: number | null;
  numerator: number | null;
  denominator: number | null;
}

/** RATE tipi: { value:"0.14", numerator:1, denominator:720 } (value yüzde METNİ). */
function rateOf(raw: unknown): RateValue {
  const empty: RateValue = { pct: null, numerator: null, denominator: null };
  if (raw === null || raw === undefined) return empty;
  if (typeof raw === "number" || typeof raw === "string") {
    const n = Number(raw);
    return Number.isFinite(n) ? { ...empty, pct: n } : empty;
  }
  if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const v = Number(o.value);
    const n = Number(o.numerator);
    const d = Number(o.denominator);
    return {
      pct: Number.isFinite(v) ? v : null,
      numerator: Number.isFinite(n) ? n : null,
      denominator: Number.isFinite(d) ? d : null,
    };
  }
  return empty;
}

export function parseSellerStandards(json: unknown): StandardsResult | null {
  const parsed = StandardsSchema.safeParse(json);
  if (!parsed.success) return null;
  const byKey = new Map(parsed.data.metrics.map((m) => [m.metricKey, m.value]));
  const defect = rateOf(byKey.get("DEFECTIVE_TRANSACTION_RATE"));
  const cases = rateOf(byKey.get("CLAIMS_SAF_RATE"));
  const late = rateOf(byKey.get("SHIPPING_MISS_RATE"));
  const tracking = rateOf(byKey.get("VALID_TRACKING_UPLOADED_WITHIN_HANDLING_RATE"));
  const txRaw = byKey.get("MIN_TXN_COUNT");
  const tx = typeof txRaw === "number" ? txRaw : Number(txRaw);
  const lvl = parsed.data.standardsLevel;
  const level: SellerLevel | null =
    lvl === "TOP_RATED" || lvl === "ABOVE_STANDARD" || lvl === "BELOW_STANDARD" ? lvl : null;
  return {
    level,
    metrics: {
      defectRatePct: defect.pct,
      defectCount: defect.numerator,
      casesRatePct: cases.pct,
      casesCount: cases.numerator,
      lateShipmentRatePct: late.pct,
      lateShipmentCount: late.numerator,
      trackingRatePct: tracking.pct,
      transactions: Number.isFinite(tx) ? tx : (defect.denominator ?? null),
      evaluationMonth: parsed.data.cycle?.evaluationMonth ?? null,
    },
  };
}

/** Mevcut (CURRENT) satıcı seviyesi + metrikler. Hata fırlatmaz. */
export async function getSellerStandardsProfile(
  ebayAccountId: string,
  marketplace: string
): Promise<AnalyticsResult<StandardsResult | null>> {
  try {
    const token = await getValidToken(ebayAccountId);
    const url = `${apiBase()}/sell/analytics/v1/seller_standards_profile/${programForMarketplace(marketplace)}/CURRENT`;
    const out = await getJson(url, token);
    if (!out.ok) {
      return { ok: false, data: null, error: out.error, scopeMissing: isScopeError(out.status) };
    }
    const result = parseSellerStandards(out.json);
    if (!result) return { ok: false, data: null, error: "Satıcı standartları yanıtı okunamadı" };
    return { ok: true, data: result };
  } catch (err) {
    return { ok: false, data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Yanıt gerçekten bir trafik raporu şeklinde mi? (bozuk yanıtı "sıfır trafik" sanmamak için) */
export function looksLikeTrafficReport(json: unknown): boolean {
  if (typeof json !== "object" || json === null) return false;
  const o = json as Record<string, unknown>;
  return Array.isArray(o.records) || typeof o.header === "object" || o.reportType === "TRAFFIC";
}
