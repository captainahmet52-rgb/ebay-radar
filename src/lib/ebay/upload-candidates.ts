// Oto-yükleme aday seçimi (worker): mağaza profiline göre depodan YÜKLENMEYE HAZIR ürünler.
//
// Süzgeçler (indeksli: DepotProduct @@index([status, category])):
//   aktif + stokta + pazar + Amazon fiyat aralığı + kategori profili + eBay satış fiyatı bandı
//   + (isteğe bağlı) son X günde satılmış. Öncelikli tema kelimesi (7 gün) ÖNCE gelir, sonra
//   fiyat stratejisi sırası. Ürün tavana ulaştıysa (en fazla DEPOT_MAX_STORES_PER_PRODUCT mağaza) ya da bu
//   mağazada zaten varsa elenir; kalanlar daha az mağazada olan önce sıralanır (store-cap.ts).
//
// ÖLÇEK: tüm "alınmış ASIN" kümesi belleğe YÜKLENMEZ. Aday sayfaları (sınırlı) çekilir, yalnız o
// sayfanın ASIN'leri tek gruplu, parçalı sorguyla sayılır. Tarama üst sınırı vardır.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { applyStoreCap, loadStoreUse, maxStoresPerProduct } from "@/lib/ebay/store-cap";
import { convertSourceToEbayCurrency } from "@/lib/repricer";
import { resolveExtraCosts, type IntlCostSettings } from "@/lib/cross-market";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import {
  amazonRangeForEbayBand,
  depotOrderBy,
  ebayPriceForAmazon,
  isInEbayBand,
  isPriorityActive,
  sanitizeKeyword,
  type PriceStrategy,
  type PricingParams,
} from "@/lib/ebay/upload-strategy";

/** Ürün başına komisyon farkı için Amazon aralığı ön süzgeci bu oranda genişletilir (kesin süzme sonra). */
const BAND_PREFILTER_SLACK = 0.08;
const MIN_PAGE = 100;
const MAX_PAGE = 500;
/** Bir aşamada taranacak azami satır = ihtiyaç × bu çarpan (alt sınır MIN_SCAN). */
const SCAN_MULTIPLIER = 12;
const MIN_SCAN = 600;
const MS_PER_DAY = 24 * 3600 * 1000;
/** DepotProduct.ebayFeeRate varsayılanı ve poll-product'taki varsayılan marj. */
const DEFAULT_COMMISSION = 0.136;
const DEFAULT_MARGIN = 0.2;

export interface StoreProfileInput {
  uploadCategories: readonly string[];
  ebayPriceMin: number | null;
  ebayPriceMax: number | null;
  uploadPriceStrategy: string;
  priorityKeyword: string | null;
  priorityUntil: Date | null;
}

export interface CandidateContext {
  /** Kullanıcının Amazon kaynak pazarı. */
  market: string;
  /** Kullanıcının genel Amazon fiyat aralığı ayarı. */
  minAmazon: number;
  maxAmazon: number;
  soldWithinDays: number | null;
  pricing: PricingParams;
  /** Kullanıcının eBay pazarı (EBAY_US | EBAY_GB…): ürün tavanı pazar başına sayılır. */
  ebaySite?: string;
  now?: Date;
}

export interface DepotCandidate {
  id: string;
  asin: string;
  title: string | null;
  imageUrl: string | null;
  category: string | null;
  amazonMarket: string;
  amazonPrice: number | null;
  ebayFeeRate: number;
  /** Bu adayın hesaplanan eBay satış fiyatı. */
  ebayPrice: number | null;
}

const SELECT = {
  id: true,
  asin: true,
  title: true,
  imageUrl: true,
  category: true,
  amazonMarket: true,
  amazonPrice: true,
  ebayFeeRate: true,
} as const;

/** Kullanıcı ayarlarından fiyat motoru girdileri (poll-product ile AYNI kaynak: marj, kur, ek maliyetler). */
export async function resolvePricingParams(user: {
  uploadEbaySite: string;
  uploadSourceMarket: string;
  uploadProfitMarginPct: number;
} & IntlCostSettings): Promise<PricingParams> {
  const extras = resolveExtraCosts(user, user.uploadSourceMarket, user.uploadEbaySite);
  const ebayPerSource = await convertSourceToEbayCurrency(1, user.uploadSourceMarket, user.uploadEbaySite);
  return {
    marketplace: resolveEbayMarketplace(user.uploadEbaySite),
    commission: DEFAULT_COMMISSION,
    margin: user.uploadProfitMarginPct > 0 ? user.uploadProfitMarginPct / 100 : DEFAULT_MARGIN,
    extraRate: extras.extraRate,
    extraSourceFixed: extras.extraSourceFixed,
    ebayPerSource,
  };
}

/** Profili geçerli stratejiye indirger (bilinmeyen → mixed). */
export function asStrategy(v: string): PriceStrategy {
  return v === "cheap" || v === "expensive" ? v : "mixed";
}

/** Depo WHERE'i (Prisma) — profil + kullanıcı ayarları. keyword verilirse başlık ILIKE eklenir. */
export function buildCandidateWhere(
  profile: StoreProfileInput,
  ctx: CandidateContext,
  keyword: string | null
): Prisma.DepotProductWhereInput {
  const now = ctx.now ?? new Date();
  // eBay bandı → Amazon maliyet aralığı; kullanıcının genel aralığıyla KESİŞİR
  const band = amazonRangeForEbayBand(profile.ebayPriceMin, profile.ebayPriceMax, ctx.pricing, BAND_PREFILTER_SLACK);
  const gte = Math.max(ctx.minAmazon, band.minAmazon ?? 0);
  const lte = band.maxAmazon === null ? ctx.maxAmazon : Math.min(ctx.maxAmazon, band.maxAmazon);

  const soldCutoff = ctx.soldWithinDays ? new Date(now.getTime() - ctx.soldWithinDays * MS_PER_DAY) : null;
  return {
    status: "active",
    amazonStockStatus: "in_stock",
    amazonMarket: ctx.market,
    amazonPrice: { not: null, gte, lte },
    ...(profile.uploadCategories.length > 0 ? { category: { in: [...profile.uploadCategories] } } : {}),
    ...(soldCutoff ? { lastSoldAt: { gte: soldCutoff } } : {}),
    ...(keyword ? { title: { contains: keyword, mode: "insensitive" as const } } : {}),
  };
}

interface PhaseArgs {
  where: Prisma.DepotProductWhereInput;
  orderBy: Prisma.DepotProductOrderByWithRelationInput[];
  need: number;
  profile: StoreProfileInput;
  ctx: CandidateContext;
  exclude: Set<string>;
  /** Bu mağazaya geri yüklenmeyecek ASIN'ler (ör. rotasyonla yakın zamanda kapatılanlar). */
  excludeAsins?: ReadonlySet<string>;
  /** Adayın yükleneceği mağaza (kendi ilanı tavana sayılmaz). */
  storeId: string;
  /** Ürün başına en fazla mağaza. */
  cap: number;
}

/** Tek aşama: sayfa sayfa tara, alınmış/dışlanmış/bant-dışı olanları ele, `need` kadar topla. */
async function collectPhase(a: PhaseArgs): Promise<DepotCandidate[]> {
  const out: DepotCandidate[] = [];
  const pageSize = Math.min(MAX_PAGE, Math.max(MIN_PAGE, a.need * 3));
  const maxScan = Math.max(MIN_SCAN, a.need * SCAN_MULTIPLIER);
  const bandActive = a.profile.ebayPriceMin !== null || a.profile.ebayPriceMax !== null;

  for (let skip = 0; skip < maxScan && out.length < a.need; skip += pageSize) {
    const rows = await prisma.depotProduct.findMany({
      where: a.where,
      orderBy: a.orderBy,
      select: SELECT,
      skip,
      take: pageSize,
    });
    if (rows.length === 0) break;

    const fresh = rows.filter((r) => !a.exclude.has(r.id) && !a.excludeAsins?.has(r.asin));
    // Tavan dolu / bu mağazada zaten var → elenir; kalanlar daha az mağazada olan önce
    const use = await loadStoreUse(fresh.map((r) => r.asin), a.storeId, a.ctx.ebaySite);
    for (const r of applyStoreCap(fresh, use, a.cap)) {
      if (out.length >= a.need) break;
      // KESİN eBay fiyatı: ürünün gerçek komisyonuyla, yükleme fiyatıyla birebir aynı formül
      const price = r.amazonPrice === null ? null : ebayPriceForAmazon(r.amazonPrice, { ...a.ctx.pricing, commission: r.ebayFeeRate });
      if (bandActive && !isInEbayBand(price, a.profile.ebayPriceMin, a.profile.ebayPriceMax)) continue;
      out.push({ ...r, ebayPrice: price });
      a.exclude.add(r.id);
    }
    if (rows.length < pageSize) break;
  }
  return out;
}

export interface CandidateResult {
  candidates: DepotCandidate[];
  /** Tema (öncelikli kelime) eşleşmesiyle gelen aday sayısı. */
  priorityMatched: number;
}

/**
 * Bir mağaza için en fazla `need` yeni aday seçer. `exclude` (depo id'leri) çağıranla paylaşılır:
 * aynı çalıştırmada başka mağazaya verilenler yinelenmez; bu çağrıda seçilenler de içine eklenir.
 */
export async function fetchStoreCandidates(args: {
  profile: StoreProfileInput;
  ctx: CandidateContext;
  need: number;
  exclude: Set<string>;
  excludeAsins?: ReadonlySet<string>;
  /** Yüklenecek mağazanın id'si (EbayAccount.id). */
  storeId: string;
}): Promise<CandidateResult> {
  const { profile, ctx, need, exclude, excludeAsins, storeId } = args;
  const cap = maxStoresPerProduct();
  if (need <= 0) return { candidates: [], priorityMatched: 0 };
  const now = ctx.now ?? new Date();
  const orderBy = depotOrderBy(asStrategy(profile.uploadPriceStrategy));

  let priority: DepotCandidate[] = [];
  const keyword = isPriorityActive(profile.priorityKeyword, profile.priorityUntil, now)
    ? sanitizeKeyword(profile.priorityKeyword)
    : null;
  if (keyword) {
    priority = await collectPhase({ where: buildCandidateWhere(profile, ctx, keyword), orderBy, need, profile, ctx, exclude, excludeAsins, storeId, cap });
  }

  const rest =
    priority.length < need
      ? await collectPhase({ where: buildCandidateWhere(profile, ctx, null), orderBy, need: need - priority.length, profile, ctx, exclude, excludeAsins, storeId, cap })
      : [];
  return { candidates: [...priority, ...rest], priorityMatched: priority.length };
}
