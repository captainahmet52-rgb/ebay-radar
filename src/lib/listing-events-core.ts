// İlan olayları (Stok & Fiyat günlüğü) — SAF olay üretimi. DB/ağ yok → vitest ile doğrulanır.
// Kural: YALNIZ değişimde olay üretilir (aynı durum tekrar yazılmaz); poll hızını etkilemesin diye
// bir ürün taramasındaki tüm olaylar tek createMany'de yazılır (src/lib/listing-events.ts).

export const LISTING_EVENT_TYPES = [
  "price_up",
  "price_down",
  "out_of_stock",
  "back_in_stock",
  "removed",
  "limit_block",
] as const;
export type ListingEventType = (typeof LISTING_EVENT_TYPES)[number];

/** Sayfa filtre çipleri → olay türleri. */
export const EVENT_FILTERS = {
  all: [...LISTING_EVENT_TYPES],
  price: ["price_up", "price_down"],
  out: ["out_of_stock", "removed"],
  back: ["back_in_stock"],
} as const satisfies Record<string, readonly ListingEventType[]>;
export type EventFilter = keyof typeof EVENT_FILTERS;

export const EVENT_TYPE_LABEL: Record<ListingEventType, string> = {
  price_up: "Fiyat arttı",
  price_down: "Fiyat düştü",
  out_of_stock: "Stok bitti",
  back_in_stock: "Stok geldi",
  removed: "Amazon'dan kalktı",
  limit_block: "Limit engeli",
};

export interface ListingEventRow {
  userId: string;
  ebayAccountId: string;
  listingId: string;
  productId: string;
  type: ListingEventType;
  oldValue: number | null;
  newValue: number | null;
  detail: string | null;
}

export interface PollListing {
  id: string;
  userId: string;
  ebayAccountId: string;
  status: string;
  currentPrice: number | null;
  currentQty: number;
  ebayListingId: string | null;
}

/** Stok kaynaklı duraklatma sebepleri (fiyat sıçraması / taban altı stok olayı DEĞİL). */
const STOCK_REASONS = new Set(["out_of_stock", "low_stock"]);
export const isStockPauseReason = (reason: string | null | undefined): boolean => !!reason && STOCK_REASONS.has(reason);

function row(
  productId: string,
  l: PollListing,
  type: ListingEventType,
  oldValue: number | null,
  newValue: number | null,
  detail: string | null = null
): ListingEventRow {
  return { userId: l.userId, ebayAccountId: l.ebayAccountId, listingId: l.id, productId, type, oldValue, newValue, detail };
}

/**
 * Tarama ürünü DURAKLATTI: şu an AKTİF olan, eBay'de yayında listelerde "stok bitti" olayı.
 * Yalnız stok sebepleri; fiyat sıçraması / taban altı için olay yok.
 */
export function eventsForPause(productId: string, listings: PollListing[], pauseReason: string | null): ListingEventRow[] {
  if (!isStockPauseReason(pauseReason)) return [];
  return listings
    .filter((l) => l.status === "active" && !!l.ebayListingId)
    .map((l) => row(productId, l, "out_of_stock", l.currentQty, 0, pauseReason));
}

export interface ActiveListingUpdate {
  listing: PollListing;
  /** Yeni hesaplanan eBay fiyatı. */
  newPrice: number;
  /** Histerezisi aşan anlamlı fiyat farkı mı (src/lib/repricer isSignificantChange). */
  priceSignificant: boolean;
}

/**
 * Tarama ürünü AKTİF bıraktı: listeler için fiyat değişimi + (duraklatılmıştan dönüşte) stok geldi.
 *  - fiyat: eski fiyat biliniyorsa, anlamlı fark varsa ve ilan eBay'de yayındaysa
 *  - stok geldi: liste "paused"tı ve ürünün ÖNCEKİ duraklatma sebebi stoktu
 */
export function eventsForActive(
  productId: string,
  updates: ActiveListingUpdate[],
  previousPauseReason: string | null,
  newQty: number
): ListingEventRow[] {
  const out: ListingEventRow[] = [];
  for (const { listing: l, newPrice, priceSignificant } of updates) {
    if (!l.ebayListingId) continue; // henüz yayınlanmamış taslak: günlük kirlenmesin
    const old = l.currentPrice;
    if (old != null && old > 0 && priceSignificant && newPrice !== old) {
      out.push(row(productId, l, newPrice > old ? "price_up" : "price_down", old, newPrice));
    }
    if (l.status === "paused" && isStockPauseReason(previousPauseReason) && newQty > 0) {
      out.push(row(productId, l, "back_in_stock", 0, newQty));
    }
  }
  return out;
}
