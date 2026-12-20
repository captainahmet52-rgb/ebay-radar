// Stok takibine giren ürünler — TEK kural: leaseStockBatch (eklenti kirası), bayat-veri koruması
// ve Kaptan kapasite sayımı aynı tanımı kullanır.
//   Ürün: aktif, ya da stok/fiyat kaynaklı duraklatılmış (auto-recovery adayı; manuel duraklatma hariç).
//   İlan: operasyonel (açık + bağlantısı kopuk olmayan) mağazada yayında / yayın hattında / kurtarılabilir.

import type { Prisma } from "@prisma/client";
import { OPERATIONAL_STORE_WHERE } from "@/lib/ebay/listing-eligibility";

/** Bu sebeplerle duraklatılmış ürün stok geri gelince otomatik açılabilir ("manual" hariç). */
export const RECOVERABLE_REASONS = ["out_of_stock", "low_stock", "price_spike", "floor", "stale"];

// Hiç böyle ilanı olmayan ürün (yayına çıkmamış, kapatılmış, hatayla bloke, kapalı mağaza) taranmaz.
export const TRACKABLE_LISTING: Prisma.ListingWhereInput = {
  ebayAccount: OPERATIONAL_STORE_WHERE,
  OR: [
    // eBay'de yayınlanmış ve kapatılmamış → oversell riski var, durumu ne olursa olsun izle
    { ebayListingId: { not: null }, status: { not: "ended" } },
    // Yayın hattında (aktif) → ilk yayın / fiyat-stok güncellemesi bu taramayla olur
    { status: "active" },
    // Stok sebebiyle duraklatılmış, eBay hatası yok → auto-recovery adayı
    { status: "paused", lastEbayError: null },
  ],
};

export const STOCK_TRACKABLE: Prisma.ProductWhereInput = {
  OR: [{ status: "active" }, { status: "paused", pauseReason: { in: RECOVERABLE_REASONS } }],
  listings: { some: TRACKABLE_LISTING },
};
