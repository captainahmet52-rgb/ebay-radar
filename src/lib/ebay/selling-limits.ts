// eBay satış limitlerini okur + önerilen günlük yükleme planını hesaplayıp mağazaya yazar.
//
// Kaynaklar:
//   - Sell Account API  GET /sell/account/v1/privilege  → aylık adet/tutar limiti
//   - Trading API       GetUser                         → geri bildirim puanı + kayıt tarihi + kayıtlı ülke
//   - Identity API      /commerce/identity/v1/user     → alıcının gördüğü mağaza adı
//   - Trading API       GetMyeBaySelling (özet)         → aylık limitten kalan adet/tutar
//   - Kendi DB'miz                                      → aktif (bitmemiş) ilan sayısı
//
// Hiçbir adım mağaza bağlama / yükleme akışını BOZMAZ: her kaynak ayrı try/catch'te,
// okunamayan alan null kalır (öneri güvenli varsayılana düşer). Token ASLA loglanmaz.
//
// Ölçek: tüm aktif mağazalar sayfa sayfa (cursor) + sınırlı eşzamanlılıkla işlenir;
// ilan sayıları mağaza başına değil parça başına TEK groupBy ile alınır.

import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { fetchEbayUsername } from "@/lib/ebay/identity";
import { fetchSellerUserInfo, fetchSellingLimitsLeft } from "@/lib/ebay/trading";
import { accountAgeDays, recommendUploadPlan, UNCOUNTED_LISTING_STATUSES } from "@/lib/ebay/upload-plan";
import { isUsRegisteredStore, US_REGISTERED_OK } from "@/lib/ebay/ship-from";
import { fetchStoreTier, storeTierData } from "@/lib/ebay/store-subscription";
import { DISABLED_MARKETPLACES } from "@/lib/ebay-markets";
import { DB_CHUNK, runBatched } from "@/lib/batch";
import { notifyUserTelegram } from "@/lib/telegram";
import { resumeAfterLimitRaise } from "@/lib/ebay/limit-resume";
import { storeName } from "@/lib/store-name";

const PRIVILEGE_PATH = "/sell/account/v1/privilege";
/** eBay API'sine aynı anda en fazla bu kadar mağaza için gidilir. */
const REFRESH_CONCURRENCY = 5;

export interface SellingLimits {
  qty: number | null;
  amount: number | null;
  currency: string | null;
}

interface PrivilegeResponse {
  sellingLimit?: {
    amount?: { value?: string | number; currency?: string };
    quantity?: number | string;
  };
}

/** Sell Account /privilege yanıtını sade limite çevirir (saf). Limit yoksa hepsi null. */
export function parsePrivilege(res: PrivilegeResponse | null | undefined): SellingLimits {
  const limit = res?.sellingLimit;
  const qty = Number(limit?.quantity);
  const amount = Number(limit?.amount?.value);
  return {
    qty: Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : null,
    amount: Number.isFinite(amount) && amount > 0 ? amount : null,
    currency: limit?.amount?.currency ?? null,
  };
}

/** Eski sınır biliniyorken yeni değer büyükse ya da sınır kalktıysa true. */
function isLimitRaised(old: AccountForRefresh, next: SellingLimits): boolean {
  const raised = (before: number | null, after: number | null) => before !== null && (after === null || after > before);
  return raised(old.sellingLimitQty, next.qty) || raised(old.sellingLimitAmount, next.amount);
}

/** Bugünün (UTC) başlangıcı — "günde 1 bildirim" ve günlük sayımlar için. */
function startOfUtcDay(now: Date): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

async function readPrivilege(client: EbayClient, label: string): Promise<SellingLimits | null> {
  try {
    return parsePrivilege(await client.get<PrivilegeResponse>(PRIVILEGE_PATH));
  } catch (err) {
    console.warn(`[selling-limits] ${label} privilege okunamadı:`, err instanceof Error ? err.message : err);
    return null;
  }
}

interface ListingCounts {
  activeListings: number;
  /** Toplam stok adedi: eBay limiti ilanı değil adedi sayar */
  listedQty: number | null;
  avgEbayPrice: number | null;
}
const NO_LISTINGS: ListingCounts = { activeListings: 0, listedQty: 0, avgEbayPrice: null };

function toListingCounts(r: { _count: { _all: number }; _sum: { currentQty: number | null }; _avg: { currentPrice: number | null } }): ListingCounts {
  return { activeListings: r._count._all, listedQty: r._sum.currentQty, avgEbayPrice: r._avg.currentPrice };
}

/** Mağazanın eBay limitine sayılan ilanları (adet, stok toplamı, ortalama satış fiyatı). */
async function readListingCounts(ebayAccountId: string): Promise<ListingCounts> {
  return toListingCounts(
    await prisma.listing.aggregate({
      where: { ebayAccountId, status: { notIn: [...UNCOUNTED_LISTING_STATUSES] } },
      _count: { _all: true },
      _sum: { currentQty: true },
      _avg: { currentPrice: true },
    })
  );
}

async function readUserInfo(marketplace: string, token: string, label: string) {
  try {
    const info = await fetchSellerUserInfo(marketplace, token);
    return info.ack === "Failure" ? null : info;
  } catch (err) {
    console.warn(`[selling-limits] ${label} GetUser okunamadı:`, err instanceof Error ? err.message : err);
    return null;
  }
}

async function readUsername(token: string, label: string) {
  try {
    return await fetchEbayUsername(token);
  } catch (err) {
    console.warn(`[selling-limits] ${label} mağaza adı okunamadı:`, err instanceof Error ? err.message : err);
    return null;
  }
}

async function readLimitsLeft(marketplace: string, token: string, label: string) {
  try {
    return await fetchSellingLimitsLeft(marketplace, token);
  } catch (err) {
    console.warn(`[selling-limits] ${label} kalan limit okunamadı:`, err instanceof Error ? err.message : err);
    return null;
  }
}

interface AccountForRefresh {
  id: string;
  marketplace: string;
  // Okunamayan kaynakta eski değer korunur
  sellingLimitQty: number | null;
  sellingLimitAmount: number | null;
  sellingLimitCurrency: string | null;
  feedbackScore: number | null;
  ebayRegisteredAt: Date | null;
}

/**
 * Tek mağazanın limitlerini eBay'den okur, öneriyi hesaplar, EbayAccount'a yazar.
 * `counts` verilmezse DB'den sayılır (toplu yenilemede dışarıdan verilir).
 */
export async function refreshAccountLimits(
  account: AccountForRefresh,
  counts?: ListingCounts
): Promise<{ recommendedDailyUpload: number; reasonTr: string; limits: SellingLimits | null; resumed: boolean }> {
  const token = await getValidToken(account.id);
  const client = new EbayClient(token, undefined, () => getValidToken(account.id));

  const [limits, userInfo, counted, storeTier, left, username] = await Promise.all([
    readPrivilege(client, account.id),
    readUserInfo(account.marketplace, token, account.id),
    counts ?? readListingCounts(account.id),
    // Mağaza paketi: yalnız bilgi. Okunamazsa null → eski değer korunur.
    fetchStoreTier(client),
    readLimitsLeft(account.marketplace, token, account.id),
    readUsername(token, account.id),
  ]);

  // Okunamayan kaynakta eski değer korunur; hiç yoksa null (öneri güvenli varsayılan)
  const qty = limits ? limits.qty : account.sellingLimitQty;
  const amount = limits ? limits.amount : account.sellingLimitAmount;
  const currency = limits ? limits.currency : account.sellingLimitCurrency;
  const feedbackScore = userInfo?.feedbackScore ?? account.feedbackScore;
  const registeredAt = userInfo?.registrationDate ?? account.ebayRegisteredAt;

  const plan = recommendUploadPlan({
    limitQty: qty,
    limitAmount: amount,
    feedbackScore,
    accountAgeDays: accountAgeDays(registeredAt),
    limitQtyLeft: left?.qty,
    limitAmountLeft: left?.amount,
    ...counted,
  });

  await prisma.ebayAccount.update({
    where: { id: account.id },
    data: {
      sellingLimitQty: qty,
      sellingLimitAmount: amount,
      sellingLimitCurrency: currency,
      // Okunamadıysa null: eski kalan sayı yeni tarihle yanlış görünür
      sellingLimitQtyLeft: left?.qty ?? null,
      sellingLimitAmountLeft: left?.amount ?? null,
      feedbackScore,
      ebayRegisteredAt: registeredAt,
      limitsCheckedAt: new Date(),
      recommendedDailyUpload: plan.daily,
      ...(storeTier ? storeTierData(storeTier) : {}),
      ...(username ? { ebayUsername: username } : {}),
    },
  });
  // Yalnız henüz bilinmiyorsa (null) yazılır: konum testinin sonucu ezilmez.
  if (isUsRegisteredStore(account.marketplace, userInfo?.registrationCountry)) {
    await prisma.ebayAccount.updateMany({
      where: { id: account.id, canListFromUs: null },
      data: { canListFromUs: true, usTestResult: US_REGISTERED_OK },
    });
  }
  // Okunamayan ya da yükselmeyen limitte durdurma aynen kalır
  const resumed = limits && isLimitRaised(account, limits) ? await resumeAfterLimitRaise(account.id) : false;
  return { recommendedDailyUpload: plan.daily, reasonTr: plan.reasonTr, limits, resumed };
}

/** Mağaza id'siyle tek mağaza yenileme (bağlanma akışı için). Hata fırlatabilir — çağıran yakalar. */
export async function refreshAccountLimitsById(ebayAccountId: string) {
  const account = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: {
      id: true,
      marketplace: true,
      sellingLimitQty: true,
      sellingLimitAmount: true,
      sellingLimitCurrency: true,
      feedbackScore: true,
      ebayRegisteredAt: true,
    },
  });
  if (!account) throw new Error(`EbayAccount bulunamadı: ${ebayAccountId}`);
  return refreshAccountLimits(account);
}

export interface RefreshAllResult {
  total: number;
  refreshed: number;
  failed: number;
}

/**
 * Tüm AKTİF mağazaların limitlerini günlük yeniler. cursor ile sayfalanır (sınırsız
 * findMany yok), ilan sayıları parça başına tek groupBy, eBay çağrıları sınırlı eşzamanlı.
 * Bir mağazanın hatası diğerlerini durdurmaz.
 */
export async function refreshAllAccountLimits(): Promise<RefreshAllResult> {
  const result: RefreshAllResult = { total: 0, refreshed: 0, failed: 0 };
  let cursor: string | undefined;

  for (;;) {
    const page = await prisma.ebayAccount.findMany({
      where: {
        isActive: true,
        oauthTokenEncrypted: { not: null },
        marketplace: { notIn: [...DISABLED_MARKETPLACES] },
      },
      select: {
        id: true,
        marketplace: true,
        sellingLimitQty: true,
        sellingLimitAmount: true,
        sellingLimitCurrency: true,
        feedbackScore: true,
        ebayRegisteredAt: true,
      },
      orderBy: { id: "asc" },
      take: DB_CHUNK,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (page.length === 0) break;
    cursor = page[page.length - 1].id;
    result.total += page.length;

    const counts = await prisma.listing.groupBy({
      by: ["ebayAccountId"],
      where: { ebayAccountId: { in: page.map((a) => a.id) }, status: { notIn: [...UNCOUNTED_LISTING_STATUSES] } },
      _count: { _all: true },
      _sum: { currentQty: true },
      _avg: { currentPrice: true },
    });
    const countById = new Map(counts.map((c) => [c.ebayAccountId, toListingCounts(c)]));

    const outcomes = await runBatched(page, REFRESH_CONCURRENCY, async (account) => {
      try {
        await refreshAccountLimits(account, countById.get(account.id) ?? NO_LISTINGS);
        return true;
      } catch (err) {
        console.warn(`[selling-limits] ${account.id} yenilenemedi:`, err instanceof Error ? err.message : err);
        return false;
      }
    });
    result.refreshed += outcomes.filter(Boolean).length;
    result.failed += outcomes.filter((ok) => !ok).length;

    if (page.length < DB_CHUNK) break;
  }
  return result;
}

/** Bildirim bugün (UTC) zaten gitti mi? (saf) */
export function wasNoticedToday(limitNoticeAt: Date | null, now: Date = new Date()): boolean {
  return limitNoticeAt !== null && limitNoticeAt >= startOfUtcDay(now);
}

const LIMIT_NOTICE_TEXT = (store: string) =>
  `⚠️ eBay limitine yaklaştın, yükleme durdu (${store}). ` +
  "Limitin yenilenince ya da eBay'den limit artışı isteyince otomatik devam eder.";

/**
 * Limite yaklaşan mağaza için satıcıya GÜNDE EN FAZLA 1 kez Telegram bildirimi yollar.
 * Atomik "claim": limitNoticeAt'i güncelleyen tek çağrı bildirir (çift worker'da tekrar yok).
 */
export async function notifyLimitReachedOncePerDay(
  account: { id: string; userId: string; ebayUserId: string; ebayUsername?: string | null },
  now: Date = new Date()
): Promise<boolean> {
  const claim = await prisma.ebayAccount.updateMany({
    where: {
      id: account.id,
      OR: [{ limitNoticeAt: null }, { limitNoticeAt: { lt: startOfUtcDay(now) } }],
    },
    data: { limitNoticeAt: now },
  });
  if (claim.count === 0) return false;
  return notifyUserTelegram(account.userId, LIMIT_NOTICE_TEXT(storeName(account)));
}
