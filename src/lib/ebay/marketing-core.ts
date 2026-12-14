// Promoted Listings Standard (Genel strateji, COST_PER_SALE) — SAF yardımcılar.
// Kaynak: eBay Sell Marketing API belgeleri (2026-12 doğrulandı)
//   POST /sell/marketing/v1/ad_campaign  → {campaignName, startDate, fundingStrategy:{fundingModel:"COST_PER_SALE", bidPercentage}, marketplaceId}
//   POST /sell/marketing/v1/ad_campaign/{id}/bulk_create_ads_by_listing_id → {requests:[{bidPercentage:"4.0", listingId}]}  (ÇAĞRI BAŞINA EN FAZLA 500)
//   Kampanya başına en fazla 50.000 ilan; bidPercentage min 2.0 / tek ondalıklı ("10.75" geçersiz).
// Reklam ücreti yalnız reklamlı ilan SATILINCA, satış fiyatının bidPercentage'ı kadar alınır.
import { z } from "zod";

export const AD_CAMPAIGN_NAME = "Lean Automation";
export const AD_RATE_MIN = 2;
export const AD_RATE_MAX = 15;
// 2026-12-14: yeni mağazalar için varsayılan oran %5 (schema EbayAccount.adRatePct default ile aynı)
export const AD_RATE_DEFAULT = 5;
/** bulk_create_ads_by_listing_id çağrı başına üst sınır (eBay belgesi). */
export const AD_BULK_CHUNK = 500;
/** Kampanya başına reklam üst sınırı (eBay belgesi). */
export const AD_CAMPAIGN_MAX_ADS = 50_000;
/** "Bu ilan için reklam zaten var" — hata değil, idempotent başarı sayılır. */
const ALREADY_EXISTS_CODE = 35036;
export const ADS_MIN_SCOPE_VERSION = 2;

/** Reklam oranını doğrular: 2–15, tek ondalığa yuvarlar. Geçersizse null. */
export function validateAdRate(value: unknown): number | null {
  const n = typeof value === "string" ? parseFloat(value) : typeof value === "number" ? value : NaN;
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 10) / 10;
  if (rounded < AD_RATE_MIN || rounded > AD_RATE_MAX) return null;
  return rounded;
}

export const formatBidPercentage = (rate: number): string => rate.toFixed(1);

export function buildBulkCreatePayload(listingIds: string[], rate: number): { requests: Array<{ bidPercentage: string; listingId: string }> } {
  if (listingIds.length === 0) throw new Error("buildBulkCreatePayload: boş liste");
  if (listingIds.length > AD_BULK_CHUNK) throw new Error(`buildBulkCreatePayload: en fazla ${AD_BULK_CHUNK} ilan`);
  const bid = formatBidPercentage(rate);
  return { requests: listingIds.map((listingId) => ({ bidPercentage: bid, listingId })) };
}

export function buildCreateCampaignPayload(marketplaceId: string, rate: number, now: Date) {
  return {
    campaignName: AD_CAMPAIGN_NAME,
    startDate: now.toISOString(),
    fundingStrategy: { fundingModel: "COST_PER_SALE", bidPercentage: formatBidPercentage(rate) },
    marketplaceId,
  };
}

// ─── Yanıt ayrıştırma ───────────────────────────────────────────────────────
const ErrorItem = z.object({ errorId: z.union([z.number(), z.string()]).nullish(), message: z.string().nullish() });
const BulkResponse = z.object({
  responses: z
    .array(
      z.object({
        listingId: z.union([z.string(), z.number()]).transform(String).nullish(),
        statusCode: z.number().nullish(),
        adId: z.union([z.string(), z.number()]).transform(String).nullish(),
        errors: z.array(ErrorItem).nullish(),
      })
    )
    .nullish(),
});

export interface BulkCreateOutcome {
  created: number;
  alreadyExists: number;
  failed: number;
  /** code → {count, message}: hata türü başına örnek (mağaza başına kayıt için). */
  errors: Record<string, { count: number; message: string }>;
}

export function parseBulkCreateResponse(json: unknown): BulkCreateOutcome {
  const out: BulkCreateOutcome = { created: 0, alreadyExists: 0, failed: 0, errors: {} };
  const parsed = BulkResponse.parse(json ?? {});
  for (const r of parsed.responses ?? []) {
    const status = r.statusCode ?? 0;
    if (status >= 200 && status < 300) {
      out.created++;
      continue;
    }
    const first = r.errors?.[0];
    const code = first?.errorId != null ? String(first.errorId) : `http${status}`;
    if (Number(code) === ALREADY_EXISTS_CODE) {
      out.alreadyExists++;
      continue;
    }
    out.failed++;
    const prev = out.errors[code];
    out.errors[code] = { count: (prev?.count ?? 0) + 1, message: prev?.message ?? (first?.message ?? "bilinmeyen hata").slice(0, 160) };
  }
  return out;
}

export function mergeOutcomes(a: BulkCreateOutcome, b: BulkCreateOutcome): BulkCreateOutcome {
  const errors: BulkCreateOutcome["errors"] = { ...a.errors };
  for (const [code, e] of Object.entries(b.errors)) {
    errors[code] = { count: (errors[code]?.count ?? 0) + e.count, message: errors[code]?.message ?? e.message };
  }
  return {
    created: a.created + b.created,
    alreadyExists: a.alreadyExists + b.alreadyExists,
    failed: a.failed + b.failed,
    errors,
  };
}

/** Mağaza başına hata özeti (ListingEvent.detail, en fazla 480 karakter). */
export function summarizeAdErrors(errors: BulkCreateOutcome["errors"]): string | null {
  const items = Object.entries(errors).sort((x, y) => y[1].count - x[1].count);
  if (items.length === 0) return null;
  return items
    .slice(0, 4)
    .map(([code, e]) => `${code} ×${e.count}: ${e.message}`)
    .join(" | ")
    .slice(0, 480);
}

const CampaignsResponse = z.object({
  campaigns: z
    .array(
      z.object({
        campaignId: z.union([z.string(), z.number()]).transform(String),
        campaignName: z.string().nullish(),
        campaignStatus: z.string().nullish(),
      })
    )
    .nullish(),
});

/** Ada göre kampanya bulur; BİTMİŞ (ENDED) kampanya yeniden kullanılmaz. */
export function findCampaignByName(json: unknown, name: string): { campaignId: string; status: string | null } | null {
  const parsed = CampaignsResponse.parse(json ?? {});
  const hit = (parsed.campaigns ?? []).find((c) => c.campaignName === name && c.campaignStatus !== "ENDED");
  return hit ? { campaignId: hit.campaignId, status: hit.campaignStatus ?? null } : null;
}

/** Create yanıtındaki Location başlığından kampanya kimliği (…/ad_campaign/{id}). */
export function campaignIdFromLocation(location: string | null | undefined): string | null {
  if (!location) return null;
  const m = /\/ad_campaign\/([^/?#\s]+)/.exec(location);
  return m ? m[1] : null;
}

export function parseAdsTotal(json: unknown): number | null {
  const parsed = z.object({ total: z.number().nullish() }).safeParse(json);
  return parsed.success && typeof parsed.data.total === "number" ? parsed.data.total : null;
}

// ─── Uygunluk + pencere ─────────────────────────────────────────────────────
// no_listings: henüz yayında ilanı olmayan (ör. yeni bağlanmış) mağaza — eBay'ye hiç gidilmez
export type AdsSkipReason = "disabled" | "reauth" | "inactive" | "no_listings" | null;

export function adsSkipReason(a: { adsEnabled: boolean; oauthScopeVersion: number; isActive: boolean }): AdsSkipReason {
  if (!a.adsEnabled) return "disabled";
  if (a.oauthScopeVersion < ADS_MIN_SCOPE_VERSION) return "reauth";
  if (!a.isActive) return "inactive";
  return null;
}

export interface SyncWindow {
  mode: "full" | "incremental";
  /** incremental modda bu tarihten sonra OLUŞTURULAN ilanlar. */
  since: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const INCREMENTAL_OVERLAP_DAYS = 3;

/**
 * Reklama eklenmemiş ilanları bulmak için tek ilan başına bayrak yok (şema sabit); bu yüzden:
 *  - ilk çalışma veya Pazar (UTC) → TAM tarama (eBay "reklam zaten var" 35036 → zararsız)
 *  - diğer günler → yalnız son çalışmadan (−3 gün pay) bu yana oluşan ilanlar
 */
export function selectSyncWindow(adsSyncedAt: Date | null, now: Date): SyncWindow {
  if (!adsSyncedAt || now.getUTCDay() === 0) return { mode: "full", since: null };
  return { mode: "incremental", since: new Date(adsSyncedAt.getTime() - INCREMENTAL_OVERLAP_DAYS * DAY_MS) };
}

export const AD_SYNC_EVENT = "ad_sync";
