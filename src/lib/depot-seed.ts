// Eklenti (Chrome) Amazon arama sonuçlarından depoyu doldurma — SAF seçim mantığı.
// Kaynak: ScanRequest (kind="keyword", status="done") satırlarının result JSON'u.
// DB erişimi YOK (test edilebilsin diye); veritabanı kısmı depot-seed-db.ts'te.
import { z } from "zod";
import { checkVeroRisk, BUILTIN_VERO_BRANDS } from "@/lib/ebay/vero";
import { buildDepotData, type IntakeProduct } from "@/lib/depot-intake";

export const SEED_MIN_PRICE = 8;
export const SEED_MAX_PRICE = 150;
export const SEED_MIN_RATING = 4.0;
export const SEED_MIN_REVIEWS = 50;
export const SEED_DEFAULT_LIMIT = 500;
export const SEED_MAX_LIMIT = 1000;
/** En fazla bu kadar (en yeni) bitmiş arama satırı taranır. */
export const SEED_MAX_SCAN_ROWS = 5000;
export const SEED_SAMPLE_SIZE = 10;

const ASIN_RE = /^[A-Z0-9]{10}$/;

export type SeedBrandList = Parameters<typeof checkVeroRisk>[1];

export interface SeedScanRow {
  value: string;
  market: string;
  result: unknown;
}

const LooseNumber = z.coerce.number().finite();

// Tek ürün şeması gevşek: eksik/bozuk alan ürünü eler, satırı/diğer ürünleri düşürmez.
const KeywordItemSchema = z.object({
  asin: z.string(),
  title: z.string(),
  price: LooseNumber,
  rating: LooseNumber,
  reviews: LooseNumber,
  sponsored: z.boolean().nullish(),
  imageUrl: z.string().nullish(),
});

export interface SeedCandidate {
  asin: string;
  title: string;
  price: number;
  rating: number;
  reviews: number;
  market: "US" | "UK";
  imageUrl: string | null;
}

export interface SeedCounts {
  scannedRows: number;
  candidateItems: number;
  eligible: number;
  alreadyInDepot: number;
  veroSkipped: number;
  wouldCreate: number;
}

export interface SeedSelection {
  counts: SeedCounts;
  selected: SeedCandidate[];
}

function isHttpUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeMarket(market: string): "US" | "UK" | null {
  const m = market.trim().toUpperCase();
  return m === "US" || m === "UK" ? m : null;
}

/** result JSON → ham öğe listesi; bozuksa boş liste (asla throw etmez). */
function extractItems(result: unknown): unknown[] {
  if (!result || typeof result !== "object") return [];
  const items = (result as { items?: unknown }).items;
  return Array.isArray(items) ? items : [];
}

function toCandidate(raw: unknown, market: "US" | "UK"): SeedCandidate | null {
  const parsed = KeywordItemSchema.safeParse(raw);
  if (!parsed.success) return null;
  const it = parsed.data;
  const asin = it.asin.trim().toUpperCase();
  const title = it.title.trim();
  if (!ASIN_RE.test(asin) || !title) return null;
  if (it.sponsored === true) return null;
  if (!(it.price > 0) || it.price < SEED_MIN_PRICE || it.price > SEED_MAX_PRICE) return null;
  if (it.rating < SEED_MIN_RATING || it.reviews < SEED_MIN_REVIEWS) return null;
  const imageUrl = isHttpUrl(it.imageUrl) ? it.imageUrl : null;
  return { asin, title, price: it.price, rating: it.rating, reviews: it.reviews, market, imageUrl };
}

/** Filtreleri geçen, ASIN'e göre tekilleştirilmiş (en çok yorumlu kalır) adaylar + ham öğe sayısı. */
export function collectEligible(rows: readonly SeedScanRow[]): { eligible: SeedCandidate[]; candidateItems: number } {
  const byAsin = new Map<string, SeedCandidate>();
  let candidateItems = 0;
  for (const row of rows) {
    const market = normalizeMarket(row.market);
    const items = extractItems(row.result);
    candidateItems += items.length;
    if (!market) continue;
    for (const raw of items) {
      const c = toCandidate(raw, market);
      if (!c) continue;
      const prev = byAsin.get(c.asin);
      if (!prev || c.reviews > prev.reviews) byAsin.set(c.asin, c);
    }
  }
  return { eligible: [...byAsin.values()], candidateItems };
}

export function clampSeedLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return SEED_DEFAULT_LIMIT;
  return Math.min(SEED_MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

export interface SelectSeedOptions {
  existingAsins: ReadonlySet<string>;
  /** Verilmezse yalnız yerleşik VeRO listesi uygulanır. */
  brands?: SeedBrandList;
  limit?: number;
}

/** Tüm seçim hattı: filtre → tekilleştir → depoda olanları ele → VeRO → sırala → kırp. */
export function selectSeedProducts(rows: readonly SeedScanRow[], opts: SelectSeedOptions): SeedSelection {
  const { eligible, candidateItems } = collectEligible(rows);
  const brands = opts.brands ?? BUILTIN_VERO_BRANDS;
  const limit = clampSeedLimit(opts.limit);

  const fresh = eligible.filter((c) => !opts.existingAsins.has(c.asin));
  const alreadyInDepot = eligible.length - fresh.length;
  const safe = fresh.filter((c) => !checkVeroRisk({ brand: null, title: c.title }, brands).blocked);
  const veroSkipped = fresh.length - safe.length;

  const selected = [...safe]
    .sort((a, b) => b.reviews - a.reviews || b.rating - a.rating)
    .slice(0, limit);

  return {
    counts: {
      scannedRows: rows.length,
      candidateItems,
      eligible: eligible.length,
      alreadyInDepot,
      veroSkipped,
      wouldCreate: selected.length,
    },
    selected,
  };
}

/** DepotProduct.createMany verisi. Satış/rakip kanıtı YOK → soldCount/lastSoldAt/competitor* set edilmez. */
export function toDepotCreateData(c: SeedCandidate) {
  const intake: IntakeProduct = {
    asin: c.asin,
    title: c.title,
    imageUrl: c.imageUrl,
    category: null,
    amazonMarket: c.market,
    amazonPrice: c.price,
  };
  return { asin: c.asin, ...buildDepotData(intake) };
}

export function toSample(selected: readonly SeedCandidate[]) {
  return selected.slice(0, SEED_SAMPLE_SIZE).map((c) => ({
    asin: c.asin,
    title: c.title,
    price: c.price,
    rating: c.rating,
    reviews: c.reviews,
    market: c.market,
  }));
}
