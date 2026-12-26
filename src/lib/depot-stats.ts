// Depo istatistikleri ("Depoda ne var", kategori listesi, fiyat bantları, canlı sayaçlar).
//
// ÖLÇEK: tüm sayılar tek aggregate/FILTER sorgusuyla alınır (satır çekilmez). "Hazır" =
// aktif + stokta + ürün tavanına ulaşmamış (en fazla DEPOT_MAX_STORES_PER_PRODUCT mağazada
// yayında olan ASIN havuzdan düşer — worker ile AYNI kural). Sonuçlar bellekte ~10 dk önbelleğe alınır.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { maxStoresPerProduct } from "@/lib/ebay/store-cap";

/** İstatistik önbellek süresi. */
export const STATS_CACHE_TTL_MS = 10 * 60 * 1000;
/** Canlı sayaçlar (kullanıcı filtre oynarken) daha kısa önbellek. */
const LIVE_CACHE_TTL_MS = 60 * 1000;
/** Kategori listesinde en fazla bu kadar kategori döner (en çok hazır ürünü olanlar). */
const MAX_CATEGORY_ROWS = 80;
const MS_PER_DAY = 24 * 3600 * 1000;

// ─── Önbellek ────────────────────────────────────────────────────────────────

interface CacheEntry {
  at: number;
  value: unknown;
}
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_CACHE_ENTRIES = 500;

/** Anahtar başına TTL'li bellek önbelleği; aynı anahtara eşzamanlı istekler tek sorguyu paylaşır. */
export async function cached<T>(key: string, ttlMs: number, loader: () => Promise<T>, now: number = Date.now()): Promise<T> {
  const hit = cache.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as T;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const p = loader()
    .then((value) => {
      if (cache.size >= MAX_CACHE_ENTRIES) cache.clear(); // basit sınır: sızıntı olmasın
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Testler ve admin işlemleri için önbelleği boşaltır. */
export function clearDepotStatsCache(): void {
  cache.clear();
  inflight.clear();
}

// ─── Ortak "hazır ürün" koşulları ─────────────────────────────────────────────

export interface ReadyFilter {
  /** Amazon kaynak pazarı (US | UK | DE | AU). */
  market: string;
  /** Amazon fiyatı alt/üst sınırı (dahil). */
  minAmazon?: number | null;
  maxAmazon?: number | null;
  /** Boş/yok = tüm kategoriler. */
  categories?: readonly string[];
  /** Başlıkta (ILIKE) geçen tema kelimesi — önceden sanitizeKeyword'dan geçmiş olmalı. */
  keyword?: string | null;
  /** Son N günde satılmış (lastSoldAt) filtresi. */
  soldWithinDays?: number | null;
  maxDeliveryDays?: number | null;
  /** true → yalnız "premium" (kanıtlı talep) ürünler; eşik önceden hesaplanmış olmalı. */
  premiumThreshold?: number | null;
}

/** Ürün tavana ulaşmamış mı? (en fazla DEPOT_MAX_STORES_PER_PRODUCT mağazada yayında — store-cap.ts) */
const notAtStoreCap = (): Prisma.Sql => Prisma.sql`(
  SELECT COUNT(DISTINCT l."ebayAccountId") FROM "Product" p JOIN "Listing" l ON l."productId" = p.id
  WHERE p.asin = d.asin AND l.status <> 'ended'
) < ${maxStoresPerProduct()}`;

/** Hazır ürün WHERE parçaları (alias: d). Hepsi parametreli — enjeksiyon yok. */
export function readyConditions(f: ReadyFilter, now: Date = new Date()): Prisma.Sql[] {
  const c: Prisma.Sql[] = [
    Prisma.sql`d.status = 'active'`,
    // Yalnız satışı kanıtlı ürün yüklenir (upload-candidates ile aynı kural)
    Prisma.sql`d."soldCount" >= 1`,
    Prisma.sql`d."amazonStockStatus" = 'in_stock'`,
    Prisma.sql`d."amazonMarket" = ${f.market}`,
    Prisma.sql`d."amazonPrice" IS NOT NULL`,
    notAtStoreCap(),
  ];
  if (f.minAmazon !== null && f.minAmazon !== undefined) c.push(Prisma.sql`d."amazonPrice" >= ${f.minAmazon}`);
  if (f.maxAmazon !== null && f.maxAmazon !== undefined) c.push(Prisma.sql`d."amazonPrice" <= ${f.maxAmazon}`);
  if (f.maxDeliveryDays !== null && f.maxDeliveryDays !== undefined) c.push(Prisma.sql`(d."deliveryDays" IS NULL OR d."deliveryDays" <= ${f.maxDeliveryDays})`);
  if (f.categories && f.categories.length > 0) c.push(Prisma.sql`d.category = ANY(${[...f.categories]}::text[])`);
  if (f.keyword) c.push(Prisma.sql`d.title ILIKE ${"%" + f.keyword + "%"}`);
  if (f.soldWithinDays) {
    const cutoff = new Date(now.getTime() - f.soldWithinDays * MS_PER_DAY);
    c.push(Prisma.sql`d."lastSoldAt" >= ${cutoff}`);
  }
  if (f.premiumThreshold !== null && f.premiumThreshold !== undefined) {
    c.push(Prisma.sql`d."soldCount" >= 1`, Prisma.sql`d."rankScore" >= ${f.premiumThreshold}`);
  }
  return c;
}

function where(conds: Prisma.Sql[]): Prisma.Sql {
  return Prisma.sql`WHERE ${Prisma.join(conds, " AND ")}`;
}

// ─── "Depoda ne var" özeti ───────────────────────────────────────────────────

/** Amazon fiyat dağılımı sınırları: 0–25 / 25–50 / 50–100 / 100+. */
export const AMAZON_PRICE_BUCKETS = [
  { label: "0 – 25", min: 0, max: 25 },
  { label: "25 – 50", min: 25, max: 50 },
  { label: "50 – 100", min: 50, max: 100 },
  { label: "100+", min: 100, max: null },
] as const;

export interface DepotSummary {
  market: string;
  readyCount: number;
  avgPrice: number | null;
  minPrice: number | null;
  /** Bugün (UTC) eklenen hazır ürün sayısı. */
  todayCount: number;
  priceBands: { label: string; count: number }[];
  demand: { sold100: number; sold500: number; sold1000: number };
  /** Premium eşiği: satış kanıtlı ürünlerin rankScore üst çeyreği (yoksa null). */
  premiumThreshold: number | null;
  computedAt: string;
}

interface SummaryRow {
  total: number;
  avg: number | null;
  min: number | null;
  today: number;
  b0: number;
  b1: number;
  b2: number;
  b3: number;
  s100: number;
  s500: number;
  s1000: number;
  q3: number | null;
}

function startOfUtcDay(now: Date): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** Hazır depo özeti (pazar başına, ~10 dk önbellekli). */
export function getDepotSummary(market: string): Promise<DepotSummary> {
  return cached(`summary:${market}`, STATS_CACHE_TTL_MS, async () => {
    const now = new Date();
    const conds = readyConditions({ market }, now);
    const rows = await prisma.$queryRaw<SummaryRow[]>(Prisma.sql`
      SELECT
        count(*)::int AS total,
        avg(d."amazonPrice")::float AS avg,
        min(d."amazonPrice")::float AS min,
        (count(*) FILTER (WHERE d."createdAt" >= ${startOfUtcDay(now)}))::int AS today,
        (count(*) FILTER (WHERE d."amazonPrice" < 25))::int AS b0,
        (count(*) FILTER (WHERE d."amazonPrice" >= 25 AND d."amazonPrice" < 50))::int AS b1,
        (count(*) FILTER (WHERE d."amazonPrice" >= 50 AND d."amazonPrice" < 100))::int AS b2,
        (count(*) FILTER (WHERE d."amazonPrice" >= 100))::int AS b3,
        (count(*) FILTER (WHERE d."soldCount" >= 100))::int AS s100,
        (count(*) FILTER (WHERE d."soldCount" >= 500))::int AS s500,
        (count(*) FILTER (WHERE d."soldCount" >= 1000))::int AS s1000,
        (percentile_cont(0.75) WITHIN GROUP (ORDER BY d."rankScore") FILTER (WHERE d."soldCount" >= 1))::float AS q3
      FROM "DepotProduct" d
      ${where(conds)}
    `);
    const r = rows[0];
    const counts = [r?.b0 ?? 0, r?.b1 ?? 0, r?.b2 ?? 0, r?.b3 ?? 0];
    return {
      market,
      readyCount: r?.total ?? 0,
      avgPrice: r?.avg ?? null,
      minPrice: r?.min ?? null,
      todayCount: r?.today ?? 0,
      priceBands: AMAZON_PRICE_BUCKETS.map((b, i) => ({ label: b.label, count: counts[i] })),
      demand: { sold100: r?.s100 ?? 0, sold500: r?.s500 ?? 0, sold1000: r?.s1000 ?? 0 },
      premiumThreshold: r?.q3 ?? null,
      computedAt: now.toISOString(),
    };
  });
}

// ─── Kategori listesi ────────────────────────────────────────────────────────

export interface CategoryStat {
  category: string;
  ready: number;
  premium: number;
}

export interface CategoryStats {
  categories: CategoryStat[];
  /** Kategori bilgisi olmayan hazır ürün sayısı (kategori seçilirse bunlar yüklenmez). */
  uncategorized: number;
}

interface CategoryRow {
  category: string | null;
  ready: number;
  premium: number;
}

/** Kategori başına "N ürün hazır · M premium" (premium = satış kanıtlı + rankScore üst çeyrek). */
export function getCategoryStats(market: string): Promise<CategoryStats> {
  return cached(`categories:${market}`, STATS_CACHE_TTL_MS, async () => {
    const summary = await getDepotSummary(market);
    // Eşik yoksa (satış kanıtlı ürün yok) hiçbir ürün premium sayılmaz
    const premiumExpr =
      summary.premiumThreshold === null
        ? Prisma.sql`FALSE`
        : Prisma.sql`d."soldCount" >= 1 AND d."rankScore" >= ${summary.premiumThreshold}`;
    const rows = await prisma.$queryRaw<CategoryRow[]>(Prisma.sql`
      SELECT d.category AS category,
             count(*)::int AS ready,
             (count(*) FILTER (WHERE ${premiumExpr}))::int AS premium
      FROM "DepotProduct" d
      ${where(readyConditions({ market }))}
      GROUP BY d.category
      ORDER BY count(*) DESC
      LIMIT ${MAX_CATEGORY_ROWS + 1}
    `);
    const uncategorized = rows.find((r) => r.category === null)?.ready ?? 0;
    const categories = rows
      .filter((r): r is CategoryRow & { category: string } => r.category !== null && r.category.trim() !== "")
      .slice(0, MAX_CATEGORY_ROWS)
      .map((r) => ({ category: r.category, ready: r.ready, premium: r.premium }));
    return { categories, uncategorized };
  });
}

// ─── Canlı sayaçlar ──────────────────────────────────────────────────────────

/** Verilen filtrelere uyan, yüklenmeye hazır ürün sayısı (60 sn önbellek). */
export function countReadyDepot(f: ReadyFilter): Promise<number> {
  const key = `ready:${JSON.stringify(f)}`;
  return cached(key, LIVE_CACHE_TTL_MS, async () => {
    const rows = await prisma.$queryRaw<{ n: number }[]>(Prisma.sql`
      SELECT count(*)::int AS n FROM "DepotProduct" d ${where(readyConditions(f))}
    `);
    return rows[0]?.n ?? 0;
  });
}

export interface BandInput {
  id: string;
  /** Amazon maliyet aralığı (eBay bandından türetilmiş). null = açık uç. */
  minAmazon: number | null;
  maxAmazon: number | null;
}

/** Her eBay fiyat bandında kaç hazır ürün var — TEK sorgu (FILTER ile). */
export async function countReadyByBand(
  f: Omit<ReadyFilter, "minAmazon" | "maxAmazon">,
  bands: readonly BandInput[]
): Promise<Record<string, number>> {
  if (bands.length === 0) return {};
  const key = `bands:${JSON.stringify(f)}:${JSON.stringify(bands)}`;
  return cached(key, STATS_CACHE_TTL_MS, async () => {
    const cols = bands.map((b, i) => {
      const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
      if (b.minAmazon !== null) parts.push(Prisma.sql`d."amazonPrice" >= ${b.minAmazon}`);
      if (b.maxAmazon !== null) parts.push(Prisma.sql`d."amazonPrice" < ${b.maxAmazon}`);
      return Prisma.sql`(count(*) FILTER (WHERE ${Prisma.join(parts, " AND ")}))::int AS ${Prisma.raw(`b${i}`)}`;
    });
    const rows = await prisma.$queryRaw<Record<string, number>[]>(Prisma.sql`
      SELECT ${Prisma.join(cols, ", ")} FROM "DepotProduct" d ${where(readyConditions(f))}
    `);
    const row = rows[0] ?? {};
    const out: Record<string, number> = {};
    bands.forEach((b, i) => {
      out[b.id] = Number(row[`b${i}`] ?? 0);
    });
    return out;
  });
}

/** Tema araması: kelimeyle eşleşen hazır ürün sayısı (seçili kategori/fiyat filtreleriyle). */
export function countThemeMatches(f: ReadyFilter, keyword: string): Promise<number> {
  return countReadyDepot({ ...f, keyword });
}
