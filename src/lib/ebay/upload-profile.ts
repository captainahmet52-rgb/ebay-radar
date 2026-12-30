// Mağaza profili görünümü (API → arayüz): kategori listesi, eBay fiyat bantları + sayıları, canlı
// "yüklenmeye hazır" sayısı, yükleme planı/abonelik tavsiyesi ve uyarılar. Tüm sayılar aggregate;
// satır çekilmez (bkz. src/lib/depot-stats.ts).

import { prisma } from "@/lib/prisma";
import { isLimitPaused, limitPauseReason } from "@/lib/ebay/limit-pause";
import {
  countReadyByBand,
  countReadyDepot,
  countThemeMatches,
  getCategoryStats,
  getDepotSummary,
  type CategoryStat,
  type ReadyFilter,
} from "@/lib/depot-stats";
import { resolvePricingParams } from "@/lib/ebay/upload-candidates";
import {
  accountAgeDays,
  effectiveDailyCap,
  recommendUploadPlan,
  UNCOUNTED_LISTING_STATUSES,
  type UploadPlan,
} from "@/lib/ebay/upload-plan";
import {
  asStoreTier,
  storeSubscriptionAdvice,
  STORE_TABLE_DISCLAIMER_TR,
  type StoreTier,
  type SubscriptionAdvice,
} from "@/lib/ebay/store-subscription";
import {
  amazonRangeForEbayBand,
  EBAY_PRICE_BANDS,
  isPriorityActive,
  LOW_CATEGORY_STOCK,
  pricingFormulaTr,
  sanitizeKeyword,
  strategyHintTr,
  type PriceStrategy,
  type PricingParams,
} from "@/lib/ebay/upload-strategy";
import { asStrategy } from "@/lib/ebay/upload-candidates";

export interface BandView {
  id: string;
  label: string;
  min: number;
  max: number | null;
  count: number;
}

export interface UploadProfileView {
  account: {
    id: string;
    ebayUserId: string;
    ebayUsername: string | null;
    marketplace: string;
    shieldMode: string;
    shieldReason: string | null;
  };
  profile: {
    uploadCategories: string[];
    ebayPriceMin: number | null;
    ebayPriceMax: number | null;
    uploadPriceStrategy: PriceStrategy;
    uploadApprovalMode: "auto" | "manual";
    priorityKeyword: string | null;
    priorityUntil: string | null;
    priorityActive: boolean;
    autoIncrease: {
      enabled: boolean;
      everyDays: number;
      mode: "add" | "multiply";
      value: number;
      max: number;
      lastAt: string | null;
    };
  };
  market: string;
  categories: CategoryStat[];
  uncategorized: number;
  premiumThreshold: number | null;
  bands: BandView[];
  readyCount: number;
  formulaTr: string;
  warnings: string[];
  plan: {
    recommended: UploadPlan | null;
    effectiveDaily: number;
    activeListings: number;
    avgEbayPrice: number | null;
    strategyHint: string | null;
  };
  subscription: {
    tier: StoreTier | null;
    freeListings: number | null;
    checkedAt: string | null;
    advice: SubscriptionAdvice | null;
    disclaimer: string;
  };
  pendingApprovals: number;
}

/** Hesap + kullanıcı ayarlarını sahiplik kontrolüyle okur. Sahibi değilse null. */
async function loadOwned(userId: string, accountId: string) {
  const account = await prisma.ebayAccount.findFirst({ where: { id: accountId, userId } });
  if (!account) return null;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return user ? { account, user } : null;
}

type Owned = NonNullable<Awaited<ReturnType<typeof loadOwned>>>;

/** Profil filtresi: kategori + kullanıcının genel Amazon aralığı + (isteğe bağlı) eBay bandı. */
function readyFilterFor(o: Owned, pricing: PricingParams, band: { min: number | null; max: number | null }): ReadyFilter {
  const range = amazonRangeForEbayBand(band.min, band.max, pricing);
  const minAmazon = Math.max(o.user.uploadMinAmazonPrice, range.minAmazon ?? 0);
  const maxAmazon = range.maxAmazon === null ? o.user.uploadMaxAmazonPrice : Math.min(o.user.uploadMaxAmazonPrice, range.maxAmazon);
  return {
    market: o.user.uploadSourceMarket,
    minAmazon,
    maxAmazon,
    categories: o.account.uploadCategories,
    soldWithinDays: o.user.uploadSoldWithinDays,
    maxDeliveryDays: o.user.uploadMaxDeliveryDays,
  };
}

async function bandViews(o: Owned, pricing: PricingParams): Promise<BandView[]> {
  const inputs = EBAY_PRICE_BANDS.map((b) => {
    const r = amazonRangeForEbayBand(b.min, b.max, pricing);
    return {
      id: b.id,
      minAmazon: Math.max(o.user.uploadMinAmazonPrice, r.minAmazon ?? 0),
      maxAmazon: r.maxAmazon === null ? null : Math.min(r.maxAmazon, o.user.uploadMaxAmazonPrice),
    };
  });
  const counts = await countReadyByBand(
    { market: o.user.uploadSourceMarket, categories: o.account.uploadCategories, soldWithinDays: o.user.uploadSoldWithinDays, maxDeliveryDays: o.user.uploadMaxDeliveryDays },
    inputs
  );
  return EBAY_PRICE_BANDS.map((b) => ({ id: b.id, label: b.label, min: b.min, max: b.max, count: counts[b.id] ?? 0 }));
}

async function planInfo(o: Owned) {
  const agg = await prisma.listing.aggregate({
    where: { ebayAccountId: o.account.id, status: { notIn: [...UNCOUNTED_LISTING_STATUSES] } },
    _count: { _all: true },
    _sum: { currentQty: true },
    _avg: { currentPrice: true },
  });
  const activeListings = agg._count._all;
  const avgEbayPrice = agg._avg.currentPrice ?? null;
  const recommended = o.account.limitsCheckedAt
    ? recommendUploadPlan({
        limitQty: o.account.sellingLimitQty,
        limitAmount: o.account.sellingLimitAmount,
        limitQtyLeft: o.account.sellingLimitQtyLeft,
        limitAmountLeft: o.account.sellingLimitAmountLeft,
        listedQty: agg._sum.currentQty,
        feedbackScore: o.account.feedbackScore,
        accountAgeDays: accountAgeDays(o.account.ebayRegisteredAt),
        activeListings,
        avgEbayPrice,
      })
    : null;
  const effectiveDaily = effectiveDailyCap(o.account, o.user.uploadDailyLimit).cap;
  return { activeListings, avgEbayPrice, recommended, effectiveDaily };
}

function warningsFor(o: Owned, categories: CategoryStat[], readyCount: number): string[] {
  const out: string[] = [];
  const byName = new Map(categories.map((c) => [c.category, c.ready]));
  for (const sel of o.account.uploadCategories) {
    const ready = byName.get(sel) ?? 0;
    if (ready < LOW_CATEGORY_STOCK) {
      out.push(`"${sel}" kategorisinde yalnız ${ready} hazır ürün var — eldeki ürünlerle devam edilir, depo doldukça artar.`);
    }
  }
  if (readyCount === 0) out.push("Bu filtrelerle yüklenmeye hazır ürün yok — kategori/fiyat bandını genişlet.");
  if (o.account.shieldMode === "paused") out.push("Hesap Kalkanı yüklemeyi durdurdu — sebep düzelene kadar yeni ürün yüklenmez.");
  if (o.account.limitPausedUntil && isLimitPaused(o.account.limitPausedUntil)) {
    out.push(`${limitPauseReason(o.account.limitPausedUntil)} — o zamana kadar yeni ürün yüklenmez.`);
  }
  if (o.account.shieldMode === "careful") out.push("Hesap Kalkanı dikkatli modda — günlük yükleme yarıya indirildi.");
  return out;
}

/** Arayüzün tek seferde ihtiyaç duyduğu mağaza profili görünümü. Mağaza kullanıcıya ait değilse null. */
export async function getUploadProfileView(userId: string, accountId: string): Promise<UploadProfileView | null> {
  const o = await loadOwned(userId, accountId);
  if (!o) return null;
  const { account, user } = o;
  const pricing = await resolvePricingParams(user, account);
  const market = user.uploadSourceMarket;

  const [catStats, summary, bands, readyCount, plan, pending] = await Promise.all([
    getCategoryStats(market),
    getDepotSummary(market),
    bandViews(o, pricing),
    countReadyDepot(readyFilterFor(o, pricing, { min: account.ebayPriceMin, max: account.ebayPriceMax })),
    planInfo(o),
    prisma.listing.count({ where: { ebayAccountId: account.id, status: "pending_approval" } }),
  ]);

  const tier = asStoreTier(account.ebayStoreTier);
  const advice = storeSubscriptionAdvice(plan.effectiveDaily, tier, account.ebayFreeListings);
  const amountBinds = plan.recommended?.binding === "amount";

  return {
    account: {
      id: account.id,
      ebayUserId: account.ebayUserId,
      ebayUsername: account.ebayUsername,
      marketplace: account.marketplace,
      shieldMode: account.shieldMode,
      shieldReason: account.shieldReason,
    },
    profile: {
      uploadCategories: account.uploadCategories,
      ebayPriceMin: account.ebayPriceMin,
      ebayPriceMax: account.ebayPriceMax,
      uploadPriceStrategy: asStrategy(account.uploadPriceStrategy),
      uploadApprovalMode: account.uploadApprovalMode === "manual" ? "manual" : "auto",
      priorityKeyword: account.priorityKeyword,
      priorityUntil: account.priorityUntil?.toISOString() ?? null,
      priorityActive: isPriorityActive(account.priorityKeyword, account.priorityUntil),
      autoIncrease: {
        enabled: account.autoIncreaseEnabled,
        everyDays: account.autoIncreaseEveryDays,
        mode: account.autoIncreaseMode === "multiply" ? "multiply" : "add",
        value: account.autoIncreaseValue,
        max: account.autoIncreaseMax,
        lastAt: account.autoIncreaseLastAt?.toISOString() ?? null,
      },
    },
    market,
    categories: catStats.categories,
    uncategorized: catStats.uncategorized,
    premiumThreshold: summary.premiumThreshold,
    bands,
    readyCount,
    formulaTr: pricingFormulaTr(pricing),
    warnings: warningsFor(o, catStats.categories, readyCount),
    plan: {
      recommended: plan.recommended,
      effectiveDaily: plan.effectiveDaily,
      activeListings: plan.activeListings,
      avgEbayPrice: plan.avgEbayPrice,
      strategyHint: strategyHintTr(asStrategy(account.uploadPriceStrategy), amountBinds),
    },
    subscription: {
      tier,
      freeListings: account.ebayFreeListings,
      checkedAt: account.storeTierCheckedAt?.toISOString() ?? null,
      advice,
      disclaimer: STORE_TABLE_DISCLAIMER_TR,
    },
    pendingApprovals: pending,
  };
}

/** Tema araması: seçili kategori + fiyat bandı içinde kelimeyle eşleşen hazır ürün sayısı. Geçersiz kelime → null. */
export async function countThemeForAccount(userId: string, accountId: string, rawKeyword: string): Promise<number | null> {
  const keyword = sanitizeKeyword(rawKeyword);
  if (!keyword) return null;
  const o = await loadOwned(userId, accountId);
  if (!o) return null;
  const pricing = await resolvePricingParams(o.user, o.account);
  return countThemeMatches(readyFilterFor(o, pricing, { min: o.account.ebayPriceMin, max: o.account.ebayPriceMax }), keyword);
}
