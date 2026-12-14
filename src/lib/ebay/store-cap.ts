// "Aynı ürün herkese gitmesin": bir depo ürünü (ASIN, pazar başına) en fazla N mağazada yayında olabilir.
//
// Sayım BAŞKA mağazalar üzerinden yapılır; mağazanın kendi ilanı tavana sayılmaz. Ürün bu mağazada zaten
// varsa (kapatılmamış ilan) tekrar aday olmaz. Tavan dolu olan ürün elenir, kalanlar "daha az mağazada
// olan önce" sıralanır (eşitlikte çağıranın sırası — fiyat stratejisi / rankScore — korunur).
//
// ÖLÇEK: sayım ASIN listesi başına TEK gruplu sorgu (JOIN + GROUP BY), liste DB_CHUNK'lık parçalara bölünür.

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chunk, DB_CHUNK } from "@/lib/batch";

/**
 * Bir ürünün aynı anda yayında olabileceği en fazla mağaza sayısı (varsayılan).
 * 1 = eski davranış (her ürün tek mağazada, özel). Gevşetmek için env DEPOT_MAX_STORES_PER_PRODUCT.
 */
export const DEPOT_MAX_STORES_PER_PRODUCT_DEFAULT = 1;

/** Tavan: env DEPOT_MAX_STORES_PER_PRODUCT geçerli pozitif tam sayıysa o, değilse varsayılan. */
export function maxStoresPerProduct(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DEPOT_MAX_STORES_PER_PRODUCT;
  if (raw === undefined || !/^\d+$/.test(raw.trim())) return DEPOT_MAX_STORES_PER_PRODUCT_DEFAULT;
  const n = Number(raw.trim());
  return n >= 1 ? n : DEPOT_MAX_STORES_PER_PRODUCT_DEFAULT;
}

export interface StoreUse {
  /** Ürünü yayında tutan BAŞKA mağaza sayısı (bu mağaza hariç). */
  others: number;
  /** Ürün bu mağazada zaten var mı (kapatılmamış ilan)? */
  own: boolean;
}

interface UseRow {
  asin: string;
  others: number;
  own: boolean;
}

/**
 * ASIN → mağaza kullanımı. Kaydı olmayan ASIN hiçbir mağazada değil demektir (haritada yok).
 * ebaySite verilirse yalnız o eBay pazarındaki ilanlar sayılır ("pazar başına").
 */
export async function loadStoreUse(asins: readonly string[], ownAccountId: string, ebaySite?: string): Promise<Map<string, StoreUse>> {
  const out = new Map<string, StoreUse>();
  for (const part of chunk(asins, DB_CHUNK)) {
    const siteFilter = ebaySite ? Prisma.sql`AND l."ebaySite" = ${ebaySite}` : Prisma.empty;
    const rows = await prisma.$queryRaw<UseRow[]>(Prisma.sql`
      SELECT p."asin" AS asin,
             COUNT(DISTINCT l."ebayAccountId") FILTER (WHERE l."ebayAccountId" <> ${ownAccountId})::int AS others,
             COALESCE(BOOL_OR(l."ebayAccountId" = ${ownAccountId}), false) AS own
      FROM "Product" p
      JOIN "Listing" l ON l."productId" = p.id
      WHERE p."asin" IN (${Prisma.join(part)})
        AND l."status" <> 'ended'
        ${siteFilter}
      GROUP BY p."asin"
    `);
    for (const r of rows) out.set(r.asin, { others: Number(r.others), own: Boolean(r.own) });
  }
  return out;
}

/**
 * Tavanı uygular (SAF): bu mağazada zaten olanı ve tavana ulaşmış olanı eler;
 * kalanı BAŞKA mağaza sayısına göre artan sıralar (kararlı sıralama). Girdiyi değiştirmez.
 */
export function applyStoreCap<T extends { asin: string }>(items: readonly T[], use: ReadonlyMap<string, StoreUse>, cap: number): T[] {
  const withCount = items.flatMap((item, index) => {
    const u = use.get(item.asin);
    if (u?.own) return [];
    const others = u?.others ?? 0;
    return others >= cap ? [] : [{ item, others, index }];
  });
  withCount.sort((a, b) => a.others - b.others || a.index - b.index);
  return withCount.map((w) => w.item);
}

/**
 * Yarış koruması (ilan oluşturmadan hemen önce): ürün bu mağazaya hâlâ verilebilir mi?
 * Tek gruplu sorgu — kapatılmamış ilanı olan mağazalar.
 */
export async function isProductOpenForStore(productId: string, ownAccountId: string, ebaySite: string | undefined, cap: number): Promise<boolean> {
  const rows = await prisma.listing.groupBy({
    by: ["ebayAccountId"],
    where: { productId, status: { not: "ended" }, ...(ebaySite ? { ebaySite } : {}) },
  });
  if (rows.some((r) => r.ebayAccountId === ownAccountId)) return false;
  return rows.length < cap;
}
