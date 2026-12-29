// POST /api/depot/intake — ürün şeması + DepotProduct veri dönüşümü (SAF; route'tan ayrıldı ki test edilebilsin).
//
// Rakip eBay ilanı alanları (Radar'dan, hepsi isteğe bağlı + null olabilir):
//   competitorItemId (≤40), competitorTitle (≤200), competitorCategoryPath (≤300),
//   competitorAspects {brand, mpn, upc, model, size, color, material} (her biri ≤120, boşlar atılır).
// Bu alanlar eBay ALICILARININ kullandığı kelimelerdir: başlık/kategori önerisi ve item specifics
// için ipucu olur. Amazon görseli/metni DEĞİLDİR; uydurma değer üretilmez.
import { z } from "zod";
import { cleanSellerId } from "@/lib/rival-stores";

export const COMPETITOR_ASPECT_KEYS = ["brand", "mpn", "upc", "model", "size", "color", "material"] as const;
export type CompetitorAspectKey = (typeof COMPETITOR_ASPECT_KEYS)[number];
export type CompetitorAspects = Partial<Record<CompetitorAspectKey, string>>;

export const COMPETITOR_ITEM_ID_MAX = 40;
/** Bir depo satırında saklanan en fazla satıcı. */
export const SOURCE_SELLERS_MAX = 20;
export const COMPETITOR_TITLE_MAX = 200;
export const COMPETITOR_CATEGORY_PATH_MAX = 300;
export const COMPETITOR_ASPECT_VALUE_MAX = 120;

/** Boş/boşluk-only metin → undefined (null/undefined da undefined). Metin dışı → olduğu gibi (zod reddeder). */
function emptyToUndefined(v: unknown): unknown {
  if (v === null || v === undefined) return undefined;
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? undefined : t;
  }
  return v;
}

const optionalText = (max: number) => z.preprocess(emptyToUndefined, z.string().max(max).optional());

/**
 * Aspect nesnesi: bilinmeyen anahtarlar atılır; değerler kırpılır; boş / metin olmayan /
 * 120 karakteri aşan değer SESSİZCE düşer (tüm ürünü reddettirmez). Hiç değer kalmazsa undefined.
 */
export function normalizeCompetitorAspects(raw: unknown): CompetitorAspects | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: CompetitorAspects = {};
  for (const key of COMPETITOR_ASPECT_KEYS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (t && t.length <= COMPETITOR_ASPECT_VALUE_MAX) out[key] = t;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const IntakeProductSchema = z.object({
  asin: z.string().min(5).max(20),
  title: z.string().nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  // Mağaza profili kategori seçimi bunu kullanır (yoksa ürün "kategorisiz" kalır)
  category: z.string().trim().min(1).max(120).nullable().optional(),
  // Radar sourceMarket: AMAZON_US → US, AMAZON_UK → UK, AMAZON_DE → DE
  amazonMarket: z.enum(["US", "UK", "DE"]).default("US"),
  amazonPrice: z.number().positive().nullable().optional(),
  competitorPrice: z.number().positive().nullable().optional(), // rakibin eBay fiyatı
  soldCount: z.number().int().min(0).nullable().optional(), // talep kanıtı
  // Son 30 günde kanıtlı satış (soldCount ömür boyu sayaçtır); Radar eski sürümse gelmez.
  recentSold: z.number().int().min(0).nullable().optional(),
  // Rakipte en son gözlenen satış anı (ISO) — "son X günde satılmış" filtresi
  lastSoldAt: z.coerce.date().nullable().optional(),
  projectedProfit: z.number().nullable().optional(),
  projectedMarginPct: z.number().nullable().optional(),
  // Rakip eBay ilanı (hepsi isteğe bağlı; Radar eski sürümse hiç gelmez)
  competitorItemId: optionalText(COMPETITOR_ITEM_ID_MAX),
  competitorTitle: optionalText(COMPETITOR_TITLE_MAX),
  competitorCategoryPath: optionalText(COMPETITOR_CATEGORY_PATH_MAX),
  competitorAspects: z.preprocess(normalizeCompetitorAspects, z.record(z.string()).optional()),
  // Ürünü satan rakip mağaza; geçersizse sessizce düşer. buildDepotData'da YOK (route ekleyerek yazar).
  sourceSeller: z.preprocess((v) => cleanSellerId(v) ?? undefined, z.string().optional()),
  // sourceKeyword kabul edilir ama SAKLANMAZ: DepotProduct'taki kolon
  // 20260705190000_remove_ebay_radar migration'ıyla düşürüldü.
  sourceKeyword: z.string().nullable().optional(),
});

export type IntakeProduct = z.infer<typeof IntakeProductSchema>;

/**
 * Yükleme sırası skoru (saf): son 30 günde en çok satan önce; eşitlikte toplamda çok satan, o da eşitse
 * en yakın zamanda satan (iki pay birlikte hep < 1, bir fazla 30 günlük satışı geçemez).
 * Son satış tarihi çoğu üründe bilinmez: tek başına ölçüt olursa çok satan ürün sona düşer.
 * Kâra göre sıralanmaz: en pahalı ürünleri öne alıyordu.
 * Son 30 gün bilinmiyorsa 1 satış sayılır. Kâr/satış yoksa 0.
 */
export function depotRankScore(
  p: Pick<IntakeProduct, "projectedProfit" | "soldCount" | "recentSold" | "lastSoldAt">
): number {
  const profit = p.projectedProfit ?? 0;
  const sold = p.soldCount ?? 0;
  if (!(profit > 0) || !(sold > 0)) return 0;
  return Math.max(1, p.recentSold ?? 1) + (0.99 * sold) / (sold + 20) + (p.lastSoldAt?.getTime() ?? 0) / 1e15;
}

export function buildDepotData(p: IntakeProduct) {
  const rankScore = depotRankScore(p);
  return {
    title: p.title ?? undefined,
    imageUrl: p.imageUrl ?? undefined,
    category: p.category ?? undefined,
    amazonMarket: p.amazonMarket,
    amazonPrice: p.amazonPrice ?? undefined,
    competitorPrice: p.competitorPrice ?? undefined,
    soldCount: p.soldCount ?? undefined,
    lastSoldAt: p.lastSoldAt ?? undefined,
    projectedProfit: p.projectedProfit ?? undefined,
    projectedMarginPct: p.projectedMarginPct ?? undefined,
    // Rakip ilan alanları: yok/null → undefined = Prisma o kolona DOKUNMAZ
    // (mevcut dolu değer null ile ezilmez; hem create hem update için geçerli).
    competitorItemId: p.competitorItemId ?? undefined,
    competitorTitle: p.competitorTitle ?? undefined,
    competitorCategoryPath: p.competitorCategoryPath ?? undefined,
    competitorAspects: p.competitorAspects && Object.keys(p.competitorAspects).length > 0 ? p.competitorAspects : undefined,
    rankScore,
  };
}

/** Depoya girmek için en az satış adedi: depo yalnız SATIŞI KANITLI ürün tutar. */
export const MIN_SOLD_COUNT = 1;

/** Satış kanıtlı mı? Yalnız soldCount sayı ve >= MIN_SOLD_COUNT ise true (null/undefined/0/NaN → false). */
export function isSaleProven(p: { soldCount?: number | null }): boolean {
  return typeof p.soldCount === "number" && p.soldCount >= MIN_SOLD_COUNT;
}
