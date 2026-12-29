// Oto-yükleme aday seçimi (worker): mağaza profiline göre depodan YÜKLENMEYE HAZIR ürünler.
//
// Süzgeçler (indeksli: DepotProduct @@index([status, category])):
//   aktif + stokta + pazar + Amazon fiyat aralığı + kategori profili + eBay satış fiyatı bandı
//   + (isteğe bağlı) son X günde satılmış. Öncelikli tema kelimesi (7 gün) ÖNCE gelir, sonra
//   fiyat stratejisi sırası. Depo kaynağı mağaza başına admin seçer (depotSource): "prime" yalnız Prime
//   Deposu (isPrime=true), "normal" yalnız Normal Depo (false/null), "mixed" yarı yarıya (biri yetmezse eksiği
//   diğeri tamamlar); sıra kuralları her grupta aynen geçerlidir. Ürün tavana ulaştıysa (en fazla DEPOT_MAX_STORES_PER_PRODUCT mağaza) ya da bu
//   mağazada zaten varsa elenir; kalanlar daha az mağazada olan önce sıralanır (store-cap.ts).
//
// ÖLÇEK: tüm "alınmış ASIN" kümesi belleğe YÜKLENMEZ. Aday sayfaları (sınırlı) çekilir, yalnız o
// sayfanın ASIN'leri tek gruplu, parçalı sorguyla sayılır. Tarama üst sınırı vardır.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MIN_SOLD_COUNT } from "@/lib/depot-intake";
import { applyStoreCap, loadStoreUse, maxStoresPerProduct } from "@/lib/ebay/store-cap";
import { convertSourceToEbayCurrency } from "@/lib/repricer";
import { resolveExtraCosts, withAdFee, type AdFeeSettings, type IntlCostSettings } from "@/lib/cross-market";
import { DEFAULT_EBAY_FEE_RATE, resolveEbayMarketplace } from "@/lib/ebay-markets";
import { parseMarginTiers } from "@/lib/margin-tiers";
import { AMAZON_OWN_BRAND_PHRASES, loadUserBlockedBrands, titleHasBrand, type VeroBrand } from "@/lib/ebay/vero";
import { variantFamilyKey } from "@/lib/ebay/variant-family";
import { userRivalSellers } from "@/lib/rival-stores";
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
const DEFAULT_COMMISSION = DEFAULT_EBAY_FEE_RATE;
const DEFAULT_MARGIN = 0.2;
/**
 * Mağazanın canlı ilan başlıkları (varyant ailesi için) bu kadarıyla sınırlı: 100K ürünlü mağazada bile
 * tek sorguda yalnız metin çekilir (~birkaç MB); en yeni ilanlar önce gelir.
 */
const LIVE_TITLES_LIMIT = 25000;

export interface StoreProfileInput {
  uploadCategories: readonly string[];
  ebayPriceMin: number | null;
  ebayPriceMax: number | null;
  uploadPriceStrategy: string;
  /** prime | normal | mixed (bilinmeyen → mixed). Yalnız admin yazar. */
  depotSource: string;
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
  maxDeliveryDays?: number | null;
  pricing: PricingParams;
  /** Kullanıcının eBay pazarı (EBAY_US | EBAY_GB…): ürün tavanı pazar başına sayılır. */
  ebaySite?: string;
  /** Verilirse kullanıcının yasaklı markası geçen adaylar elenir. */
  userId?: string;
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
  competitorPrice: true,
} as const;

/** Kullanıcı ayarlarından fiyat motoru girdileri (poll-product ile AYNI kaynak: marj, kur, ek maliyetler). */
export async function resolvePricingParams(user: {
  uploadEbaySite: string;
  uploadSourceMarket: string;
  uploadProfitMarginPct: number;
  uploadMarginTiers?: unknown;
  uploadMinProfitAmount?: number;
} & IntlCostSettings, ad?: AdFeeSettings | null): Promise<PricingParams> {
  const extras = withAdFee(resolveExtraCosts(user, user.uploadSourceMarket, user.uploadEbaySite), ad);
  const ebayPerSource = await convertSourceToEbayCurrency(1, user.uploadSourceMarket, user.uploadEbaySite);
  const tiers = parseMarginTiers(user.uploadMarginTiers);
  return {
    marketplace: resolveEbayMarketplace(user.uploadEbaySite),
    commission: DEFAULT_COMMISSION,
    margin: user.uploadProfitMarginPct > 0 ? user.uploadProfitMarginPct / 100 : DEFAULT_MARGIN,
    extraRate: extras.extraRate,
    extraSourceFixed: extras.extraSourceFixed,
    ebayPerSource,
    ...(tiers ? { marginTiers: tiers } : {}),
    ...(user.uploadMinProfitAmount != null ? { minProfit: user.uploadMinProfitAmount } : {}),
  };
}

/** Profili geçerli stratejiye indirger (bilinmeyen → mixed). */
export function asStrategy(v: string): PriceStrategy {
  return v === "cheap" || v === "expensive" ? v : "mixed";
}

export const DEPOT_SOURCES = ["prime", "normal", "mixed"] as const;
export type DepotSource = (typeof DEPOT_SOURCES)[number];

/** Depo kaynağını geçerli değere indirger (bilinmeyen → mixed). */
export function asDepotSource(v: string): DepotSource {
  return v === "prime" || v === "normal" ? v : "mixed";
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
    // Depo yalnız satışı kanıtlı ürün tutar; eski kanıtsız satırlar da asla otomatik yüklenmez.
    soldCount: { gte: MIN_SOLD_COUNT },
    amazonStockStatus: "in_stock",
    amazonMarket: ctx.market,
    amazonPrice: { not: null, gte, lte },
    ...(ctx.maxDeliveryDays != null ? { OR: [{ deliveryDays: null }, { deliveryDays: { lte: ctx.maxDeliveryDays } }] } : {}),
    ...(profile.uploadCategories.length > 0 ? { category: { in: [...profile.uploadCategories] } } : {}),
    ...(soldCutoff ? { lastSoldAt: { gte: soldCutoff } } : {}),
    ...(keyword ? { title: { contains: keyword, mode: "insensitive" as const } } : {}),
    // Amazon'un kendi markaları hiç aday olmaz (AI/görsel parası harcanmaz)
    NOT: { OR: AMAZON_OWN_BRAND_PHRASES.map((p) => ({ title: { contains: p, mode: "insensitive" as const } })) },
  };
}

/** Normal = isPrime false veya null (null "henüz kontrol edilmedi" = Prime sayılmaz). */
const PRIME_GROUP: Prisma.DepotProductWhereInput = { isPrime: true };
const NORMAL_GROUP: Prisma.DepotProductWhereInput = { OR: [{ isPrime: false }, { isPrime: null }] };

/** Depo kaynağına göre aşamalar; her aşamanın hedefi KÜMÜLATİF adettir (önceki aşamalarda bulunanlar sayılır). */
function depotSteps(source: DepotSource, need: number): { group: Prisma.DepotProductWhereInput; target: number }[] {
  if (source === "prime") return [{ group: PRIME_GROUP, target: need }];
  if (source === "normal") return [{ group: NORMAL_GROUP, target: need }];
  // mixed: yarı yarıya; biri yetmezse eksiği diğeri tamamlar (son aşama yalnız hâlâ eksik varsa sorgu atar)
  return [
    { group: PRIME_GROUP, target: Math.ceil(need / 2) },
    { group: NORMAL_GROUP, target: need },
    { group: PRIME_GROUP, target: need },
  ];
}

export function withPrimeGroup(where: Prisma.DepotProductWhereInput, group: Prisma.DepotProductWhereInput): Prisma.DepotProductWhereInput {
  return { ...where, AND: [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), group] };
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
  /**
   * Bu mağazada canlı olan + bu çağrıda seçilen varyant aileleri. Çağrı sahibi tutar;
   * kabul edilen adayın ailesi içine eklenir (aile başına en fazla 1 ürün).
   */
  families: Set<string>;
  /** Fiyatı rakibi geçen adaylar (id → aday): yalnız rakipten ucuz aday yetmezse kullanılır. */
  pricey: Map<string, DepotCandidate>;
  /** Kullanıcının yasaklı markaları. */
  blocked: readonly VeroBrand[];
}

/** Aday, aynı ailenin zaten var olduğu bir varyant mı? Değilse ailesini kaydeder (null anahtar tekilleştirilmez). */
function claimFamily(families: Set<string>, title: string | null): boolean {
  const key = variantFamilyKey(title);
  if (key === null) return true;
  if (families.has(key)) return false;
  families.add(key);
  return true;
}

/** Mağazanın canlı (bitmemiş) ilanlarının varyant ailesi anahtarları; ebaySite verilirse yalnız o pazar. */
async function loadLiveFamilies(storeId: string, ebaySite?: string): Promise<Set<string>> {
  // İndeks: Listing @@index([ebayAccountId, status, createdAt]); yalnız başlık metni çekilir
  const rows = await prisma.listing.findMany({
    where: { ebayAccountId: storeId, status: { not: "ended" }, ...(ebaySite ? { ebaySite } : {}) },
    select: { product: { select: { title: true } } },
    orderBy: { createdAt: "desc" },
    take: LIVE_TITLES_LIMIT,
  });
  const families = new Set<string>();
  for (const r of rows) {
    const key = variantFamilyKey(r.product.title);
    if (key !== null) families.add(key);
  }
  return families;
}

/**
 * Aynı ASIN'i BAŞKA pazarda zaten Product olan adaylar (ör. UK deposundaki ürün, US Product'ı olarak kayıtlı).
 * Sayfa başına TEK sorgu (sayfa ≤ MAX_PAGE < DB_CHUNK, parametre sınırı güvenli).
 * shortcut: Product.asin tekil (pazar anahtarı yok); UK adayı US Product ile çakışırsa US fiyat/stok kaynağıyla
 * listelenirdi, o yüzden atlanır. Kaldırmak için Product'ın (asin, amazonMarket) anahtarı + upsertProduct gerekir.
 */
async function loadCrossMarketAsins(rows: readonly { asin: string; amazonMarket: string }[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (rows.length === 0) return out;
  const products = await prisma.product.findMany({ where: { asin: { in: rows.map((r) => r.asin) } }, select: { asin: true, amazonMarket: true } });
  const marketByAsin = new Map(products.map((p) => [p.asin, p.amazonMarket]));
  for (const r of rows) {
    const existing = marketByAsin.get(r.asin);
    if (existing !== undefined && existing !== r.amazonMarket) out.add(r.asin);
  }
  return out;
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

    const notTaken = rows.filter(
      (r) => !a.exclude.has(r.id) && !a.excludeAsins?.has(r.asin) && !titleHasBrand(r.title ?? "", a.blocked)
    );
    const crossMarket = await loadCrossMarketAsins(notTaken);
    const fresh = notTaken.filter((r) => !crossMarket.has(r.asin));
    // Tavan dolu / bu mağazada zaten var → elenir; kalanlar daha az mağazada olan önce
    const use = await loadStoreUse(fresh.map((r) => r.asin), a.storeId, a.ctx.ebaySite);
    for (const r of applyStoreCap(fresh, use, a.cap)) {
      if (out.length >= a.need) break;
      // KESİN eBay fiyatı: ürünün gerçek komisyonuyla, yükleme fiyatıyla birebir aynı formül
      const price = r.amazonPrice === null ? null : ebayPriceForAmazon(r.amazonPrice, { ...a.ctx.pricing, commission: r.ebayFeeRate });
      if (bandActive && !isInEbayBand(price, a.profile.ebayPriceMin, a.profile.ebayPriceMax)) continue;
      if (price !== null && r.competitorPrice != null && price > r.competitorPrice) {
        a.pricey.set(r.id, { ...r, ebayPrice: price });
        continue;
      }
      if (!claimFamily(a.families, r.title)) continue;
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
  const families = await loadLiveFamilies(storeId, ctx.ebaySite);
  // Mağaza çalıştırması başına tek okuma
  const blocked = ctx.userId ? await loadUserBlockedBrands(ctx.userId) : [];

  const keyword = isPriorityActive(profile.priorityKeyword, profile.priorityUntil, now)
    ? sanitizeKeyword(profile.priorityKeyword)
    : null;

  // Takip edilen rakip mağazaların ürünleri (yalnız ABD deposu) aynı süzgeçlerle önce gelir.
  const rivals = ctx.userId && ctx.market === "US" ? await userRivalSellers(ctx.userId) : [];
  const rivalFilters: Prisma.DepotProductWhereInput[] = rivals.length > 0 ? [{ sourceSellers: { hasSome: rivals } }, {}] : [{}];

  // Depo kaynağı (prime | normal | mixed) aşamaları belirler. Her aşamanın içinde mevcut sıra aynen
  // geçerli: önce öncelikli tema kelimesi, sonra rakip mağaza, sonra fiyat stratejisi + mağaza tavanı adaleti.
  // "prime"/"normal" seçiliyse diğer depoya ASLA düşülmez.
  const candidates: DepotCandidate[] = [];
  const pricey = new Map<string, DepotCandidate>();
  let priorityMatched = 0;
  for (const { group, target } of depotSteps(asDepotSource(profile.depotSource), need)) {
    for (const kw of keyword ? [keyword, null] : [null]) {
      for (const rival of rivalFilters) {
        const left = target - candidates.length;
        if (left <= 0) break;
        const where = withPrimeGroup({ ...buildCandidateWhere(profile, ctx, kw), ...rival }, group);
        const found = await collectPhase({ where, orderBy, need: left, profile, ctx, exclude, excludeAsins, storeId, cap, families, pricey, blocked });
        if (kw) priorityMatched += found.length;
        candidates.push(...found);
      }
    }
  }
  // Rakipten pahalı ürün en son çare: yalnız günlük sayı dolmadıysa
  for (const p of pricey.values()) {
    if (candidates.length >= need) break;
    if (!claimFamily(families, p.title)) continue;
    candidates.push(p);
    exclude.add(p.id);
  }
  return { candidates, priorityMatched };
}
