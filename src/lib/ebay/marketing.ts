// Promoted Listings Standard (Genel strateji, COST_PER_SALE) — mağaza başına kampanya + günlük reklam ekleme.
import { storeName } from "@/lib/store-name";
//
// Akış (günlük, worker/jobs/ebay-ads.ts; açılışta tek mağaza için de tetiklenir):
//   1) Mağazada "Lean Automation" kampanyasını ada göre bul, yoksa oluştur → EbayAccount.adCampaignId
//   2) Aktif ve eBay'de yayında ilanları 500'lük parçalarla bulk_create_ads_by_listing_id ile ekle
//      (bidPercentage = adRatePct; oran değişimi YALNIZ yeni eklenen reklamlara uygulanır)
//   3) Sonucu mağaza başına kaydet (ListingEvent type=ad_sync) — uygunluk hataları FIRLATILMAZ.
// Kapatılınca yeni reklam eklenmez; MEVCUT reklamlar silinmez (eBay'de kampanya olduğu gibi kalır).
// Gerekli izin: sell.marketing (oauthScopeVersion >= 2); eski bağlantılar atlanır.
// Ölçek: ilanlar id imleciyle 500'er okunur; kampanya tavanı 50.000 reklam.
import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { DB_CHUNK, DB_CONCURRENCY, runBatched } from "@/lib/batch";
import {
  AD_BULK_CHUNK,
  AD_CAMPAIGN_MAX_ADS,
  AD_CAMPAIGN_NAME,
  AD_SYNC_EVENT,
  adsSkipReason,
  buildBulkCreatePayload,
  buildCreateCampaignPayload,
  campaignIdFromLocation,
  findCampaignByName,
  mergeOutcomes,
  parseAdsTotal,
  parseBulkCreateResponse,
  selectSyncWindow,
  summarizeAdErrors,
  type AdsSkipReason,
  type BulkCreateOutcome,
} from "@/lib/ebay/marketing-core";

const MARKETING = "/sell/marketing/v1";
const REQUEST_TIMEOUT_MS = 30_000;
const ACCOUNT_PAGE = 200;
export const ADS_SYNC_CONCURRENCY = 3;

function apiBase(): string {
  return process.env.EBAY_SANDBOX === "true" ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
}

/** Kampanyayı ada göre bulur; yoksa COST_PER_SALE olarak oluşturur. Kimliği döndürür. */
async function ensureCampaign(client: EbayClient, token: string, marketplace: string, rate: number): Promise<string> {
  const listed = await client.get(`${MARKETING}/ad_campaign`, {
    campaign_name: AD_CAMPAIGN_NAME,
    marketplace_id: marketplace,
    limit: "100",
  });
  const found = findCampaignByName(listed, AD_CAMPAIGN_NAME);
  if (found) return found.campaignId;

  // createCampaign gövdesiz 201 + Location döner → EbayClient (json okur) yerine ham fetch
  const res = await fetch(`${apiBase()}${MARKETING}/ad_campaign`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(buildCreateCampaignPayload(marketplace, rate, new Date())),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Kampanya oluşturulamadı HTTP ${res.status}: ${(await res.text()).slice(0, 240)}`);
  const id = campaignIdFromLocation(res.headers.get("location"));
  if (id) return id;
  const again = findCampaignByName(
    await client.get(`${MARKETING}/ad_campaign`, { campaign_name: AD_CAMPAIGN_NAME, marketplace_id: marketplace, limit: "100" }),
    AD_CAMPAIGN_NAME
  );
  if (!again) throw new Error("Kampanya oluşturuldu ama kimliği okunamadı");
  return again.campaignId;
}

export interface AdsSyncResult {
  skipped: AdsSkipReason;
  campaignId: string | null;
  mode: "full" | "incremental" | null;
  submitted: number;
  outcome: BulkCreateOutcome;
  adsTotal: number | null;
  error: string | null;
}

const EMPTY_OUTCOME: BulkCreateOutcome = { created: 0, alreadyExists: 0, failed: 0, errors: {} };

/** Aktif+yayında ilanları 500'lük parçalarla kampanyaya ekler (id imleci; bellek sabit). */
async function addListingsToCampaign(
  client: EbayClient,
  campaignId: string,
  ebayAccountId: string,
  rate: number,
  since: Date | null
): Promise<{ submitted: number; outcome: BulkCreateOutcome }> {
  let cursor: string | undefined;
  let submitted = 0;
  let outcome = EMPTY_OUTCOME;
  while (submitted < AD_CAMPAIGN_MAX_ADS) {
    const page = await prisma.listing.findMany({
      where: {
        ebayAccountId,
        status: "active",
        ebayListingId: { not: null },
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      select: { id: true, ebayListingId: true },
      orderBy: { id: "asc" },
      take: AD_BULK_CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) break;
    cursor = page[page.length - 1].id;

    // Varyasyonlu ilanlarda birden çok satır aynı eBay ilan kimliğini taşıyabilir
    const ids = Array.from(new Set(page.map((l) => l.ebayListingId as string)));
    const res = await client.post(`${MARKETING}/ad_campaign/${encodeURIComponent(campaignId)}/bulk_create_ads_by_listing_id`, buildBulkCreatePayload(ids, rate));
    outcome = mergeOutcomes(outcome, parseBulkCreateResponse(res));
    submitted += ids.length;
    if (page.length < AD_BULK_CHUNK) break;
  }
  return { submitted, outcome };
}

async function totalAds(client: EbayClient, campaignId: string): Promise<number | null> {
  try {
    return parseAdsTotal(await client.get(`${MARKETING}/ad_campaign/${encodeURIComponent(campaignId)}/ad`, { limit: "1" }));
  } catch {
    return null;
  }
}

function errMsg(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 300);
}

/** Tek mağaza reklam eşitlemesi. Uygunluk/API hataları sonuçta ve ad_sync olayında kaydedilir, fırlatılmaz. */
export async function syncAccountAds(ebayAccountId: string): Promise<AdsSyncResult> {
  const result: AdsSyncResult = { skipped: null, campaignId: null, mode: null, submitted: 0, outcome: EMPTY_OUTCOME, adsTotal: null, error: null };
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: {
      id: true,
      userId: true,
      marketplace: true,
      isActive: true,
      adsEnabled: true,
      adRatePct: true,
      adCampaignId: true,
      adsSyncedAt: true,
      oauthScopeVersion: true,
    },
  });
  if (!account) return { ...result, skipped: "disabled" };
  result.skipped = adsSkipReason(account);
  if (result.skipped) return result;

  // Yeni mağaza (reklam varsayılan AÇIK) henüz yayında ilanı yokken kampanya açmaya çalışma:
  // eBay yeni satıcıyı reklama uygun bulmayabilir; ilan çıkınca günlük iş kendiliğinden dener.
  if (!account.adCampaignId) {
    const anyListing = await prisma.listing.findFirst({
      where: { ebayAccountId, status: "active", ebayListingId: { not: null } },
      select: { id: true },
    });
    if (!anyListing) return { ...result, skipped: "no_listings" };
  }

  const now = new Date();
  const window = selectSyncWindow(account.adsSyncedAt, now);
  result.mode = window.mode;

  try {
    const token = await getValidToken(ebayAccountId);
    const client = new EbayClient(token);

    let campaignId = account.adCampaignId;
    if (!campaignId) {
      campaignId = await ensureCampaign(client, token, account.marketplace, account.adRatePct);
      await prisma.ebayAccount.update({ where: { id: ebayAccountId }, data: { adCampaignId: campaignId } });
    }
    result.campaignId = campaignId;

    try {
      Object.assign(result, await addListingsToCampaign(client, campaignId, ebayAccountId, account.adRatePct, window.since));
    } catch (err) {
      // Kayıtlı kampanya eBay'de silinmişse (404) kimliği sıfırla; sonraki çalışma yeniden kurar
      if (/\b404\b/.test(errMsg(err))) {
        await prisma.ebayAccount.update({ where: { id: ebayAccountId }, data: { adCampaignId: null } });
      }
      throw err;
    }
    result.adsTotal = await totalAds(client, campaignId);
  } catch (err) {
    result.error = errMsg(err);
  }

  const summary =
    `+${result.outcome.created} eklendi, ${result.outcome.alreadyExists} zaten vardı, ${result.outcome.failed} uygun değil` +
    (result.mode ? ` (${result.mode === "full" ? "tam tarama" : "yeni ilanlar"})` : "");
  const detail = [result.error ? `HATA: ${result.error}` : summary, summarizeAdErrors(result.outcome.errors)].filter(Boolean).join(" | ").slice(0, 480);
  try {
    await prisma.listingEvent.create({
      data: { userId: account.userId, ebayAccountId, type: AD_SYNC_EVENT, oldValue: null, newValue: result.adsTotal, detail },
    });
    await prisma.ebayAccount.update({ where: { id: ebayAccountId }, data: { adsSyncedAt: now } });
  } catch (err) {
    result.error = result.error ?? errMsg(err);
  }
  return result;
}

/** Reklamı AÇIK tüm mağazalar: cursor sayfalama + eşzamanlılık 3 (eBay kotası). Hata mağazaya özeldir. */
export async function syncAllAds(): Promise<{ total: number; skipped: number; failed: number; created: number; logs: string[] }> {
  const out = { total: 0, skipped: 0, failed: 0, created: 0, logs: [] as string[] };
  let cursor: string | undefined;
  for (;;) {
    const accounts = await prisma.ebayAccount.findMany({
      where: { adsEnabled: true, isActive: true },
      select: { id: true, ebayUserId: true, ebayUsername: true },
      orderBy: { id: "asc" },
      take: ACCOUNT_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (accounts.length === 0) break;
    cursor = accounts[accounts.length - 1].id;
    out.total += accounts.length;
    await runBatched(accounts, ADS_SYNC_CONCURRENCY, async (acc) => {
      try {
        const r = await syncAccountAds(acc.id);
        if (r.skipped) out.skipped++;
        else if (r.error) {
          out.failed++;
          out.logs.push(`${storeName(acc)}: ${r.error}`);
        } else out.created += r.outcome.created;
      } catch (err) {
        out.failed++;
        out.logs.push(`${storeName(acc)}: ${errMsg(err)}`);
      }
    });
    if (accounts.length < ACCOUNT_PAGE) break;
  }
  return out;
}

export interface AdStats {
  /** Kampanyadaki toplam reklam (eBay'den son okunan); okunamadıysa null. */
  adCount: number | null;
  /** Reklama uygun (aktif + yayında) ilan sayısı. */
  eligible: number;
  lastDetail: string | null;
  lastRunAt: Date | null;
}

/** Mağaza listesi için reklam sayıları (UI: "0 / N ilan reklamlı"). Mağaza sayısı küçüktür; yine de sınırlı eşzamanlı. */
export async function getAdStats(accountIds: string[]): Promise<Map<string, AdStats>> {
  const out = new Map<string, AdStats>();
  if (accountIds.length === 0) return out;
  const eligibleRows = await prisma.listing.groupBy({
    by: ["ebayAccountId"],
    where: { ebayAccountId: { in: accountIds }, status: "active", ebayListingId: { not: null } },
    _count: { _all: true },
  });
  const eligible = new Map(eligibleRows.map((r) => [r.ebayAccountId, r._count._all]));
  await runBatched(accountIds, Math.min(DB_CONCURRENCY, DB_CHUNK), async (id) => {
    const last = await prisma.listingEvent.findFirst({
      where: { ebayAccountId: id, type: AD_SYNC_EVENT },
      orderBy: { createdAt: "desc" },
      select: { newValue: true, detail: true, createdAt: true },
    });
    out.set(id, {
      adCount: last?.newValue != null ? Math.round(last.newValue) : null,
      eligible: eligible.get(id) ?? 0,
      lastDetail: last?.detail ?? null,
      lastRunAt: last?.createdAt ?? null,
    });
  });
  return out;
}
