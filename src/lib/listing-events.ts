// İlan olayları — DB katmanı: toplu yazım, sayfalı sorgu, saklama süresi temizliği.
// Yazım ASLA taramayı bozmaz: recordListingEventsSafe hatayı yutar ve loglar.
import { prisma } from "@/lib/prisma";
import { DB_CHUNK, chunk } from "@/lib/batch";
import { EVENT_FILTERS, type EventFilter, type ListingEventRow } from "@/lib/listing-events-core";

/** Olay satırlarını parça parça createMany ile yazar. */
export async function recordListingEvents(rows: ListingEventRow[]): Promise<number> {
  let written = 0;
  for (const part of chunk(rows, DB_CHUNK)) {
    const r = await prisma.listingEvent.createMany({ data: part });
    written += r.count;
  }
  return written;
}

/** Sıcak yol (poll-product) için: tek çağrı, hata yutulur. */
export async function recordListingEventsSafe(rows: ListingEventRow[]): Promise<void> {
  if (rows.length === 0) return;
  try {
    await recordListingEvents(rows);
  } catch (err) {
    console.error("[listing-events] yazılamadı:", err instanceof Error ? err.message : err);
  }
}

export const EVENTS_PAGE_SIZE = 50;
export const EVENTS_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ListingEventView {
  id: string;
  type: string;
  oldValue: number | null;
  newValue: number | null;
  detail: string | null;
  createdAt: Date;
  ebayAccountId: string;
  listing: { id: string; ebayListingId: string | null; product: { title: string | null; asin: string } } | null;
}

/** Kullanıcının olayları — cursor ile 50'şer (en yeni önce). */
export async function listEventsPage(
  userId: string,
  filter: EventFilter,
  cursor: string | null
): Promise<{ items: ListingEventView[]; nextCursor: string | null }> {
  const types = [...EVENT_FILTERS[filter]];
  const rows = await prisma.listingEvent.findMany({
    where: { userId, type: { in: types } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: EVENTS_PAGE_SIZE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, type: true, oldValue: true, newValue: true, detail: true, createdAt: true, ebayAccountId: true, listingId: true },
  });
  const hasMore = rows.length > EVENTS_PAGE_SIZE;
  const page = hasMore ? rows.slice(0, EVENTS_PAGE_SIZE) : rows;

  const listingIds = Array.from(new Set(page.map((r) => r.listingId).filter((x): x is string => !!x)));
  const listings = listingIds.length
    ? await prisma.listing.findMany({
        where: { id: { in: listingIds }, userId },
        select: { id: true, ebayListingId: true, product: { select: { title: true, asin: true } } },
      })
    : [];
  const byId = new Map(listings.map((l) => [l.id, l]));

  return {
    items: page.map((r) => ({
      id: r.id,
      type: r.type,
      oldValue: r.oldValue,
      newValue: r.newValue,
      detail: r.detail,
      createdAt: r.createdAt,
      ebayAccountId: r.ebayAccountId,
      listing: r.listingId ? byId.get(r.listingId) ?? null : null,
    })),
    nextCursor: hasMore ? page[page.length - 1].id : null,
  };
}

export interface StockLogCounters {
  onSale: number;
  outOfStock: number;
  priceUp30d: number;
  priceDown30d: number;
}

/** Üstteki sayaçlar: şu an satışta / stok yok + son 30 gün fiyat arttı/düştü. */
export async function getStockLogCounters(userId: string, now: Date = new Date()): Promise<StockLogCounters> {
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const [onSale, outOfStock, byType] = await Promise.all([
    prisma.listing.count({ where: { userId, status: "active", ebayListingId: { not: null } } }),
    prisma.listing.count({ where: { userId, status: "paused", currentQty: 0, ebayListingId: { not: null } } }),
    prisma.listingEvent.groupBy({
      by: ["type"],
      where: { userId, type: { in: ["price_up", "price_down"] }, createdAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const get = (t: string) => byType.find((r) => r.type === t)?._count._all ?? 0;
  return { onSale, outOfStock, priceUp30d: get("price_up"), priceDown30d: get("price_down") };
}

/** 90 günden eski olayları DB_CHUNK'lık gruplarla siler (tek DELETE tabloyu kilitlemesin). */
export async function cleanupOldListingEvents(now: Date = new Date(), maxBatches = 500): Promise<number> {
  const cutoff = new Date(now.getTime() - EVENTS_RETENTION_DAYS * DAY_MS);
  let deleted = 0;
  for (let i = 0; i < maxBatches; i++) {
    const old = await prisma.listingEvent.findMany({
      where: { createdAt: { lt: cutoff } },
      select: { id: true },
      take: DB_CHUNK,
    });
    if (old.length === 0) break;
    const r = await prisma.listingEvent.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    deleted += r.count;
    if (old.length < DB_CHUNK) break;
  }
  return deleted;
}
