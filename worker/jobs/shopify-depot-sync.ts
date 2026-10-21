// Ortak depo ürününün Shopify listelemelerini senkronlar: tedarikçi seçimi
// (AliExpress ↔ CJ yedek), fiyat ve adet. amazon-poll-product her taramada çağırır.
//
// Amazon kanalı AliExpress'e bağlı kalır; Shopify ise AliExpress tükense bile CJ
// stoktaysa satışa devam eder (sahibin kararı, 2026-10-21: kâr/fiyat bozulmuyorsa
// sormadan geç). Karar kuralları: src/lib/cj/logic.ts chooseShopifySource.
import { prisma } from "@/lib/prisma";
import { isSignificantChange } from "@/lib/repricer";
import { determineAmazonQty } from "@/lib/amazon-repricer";
import type { AliStockStatus } from "@/lib/amazon-repricer";
import { calculateShopifyPrice } from "@/lib/shopify/pricing";
import { chooseShopifySource, isCjDataFresh, pickBestCjSupplier } from "@/lib/cj/logic";
import { shopifyUpdateListingQueue } from "@/lib/queues";

type Log = (msg: string) => void;

const SYNCABLE_LISTING = {
  OR: [
    { status: "active" },
    { status: "paused", lastError: null, shopifyAccount: { isActive: true } },
  ],
};

/** Ürünün Shopify listelemelerini vitrinden kaldırır (DRAFT + qty 0) — oversell koruması. */
export async function pauseShopifyListings(depotProductId: string): Promise<number> {
  const listings = await prisma.shopifyListing.findMany({
    where: { productId: depotProductId, status: "active" },
    select: { id: true, salePrice: true },
  });
  // SIRA KRİTİK: önce Shopify işi kuyruğa (Redis'te kalıcı), sonra DB
  await Promise.all(
    listings.map((l) =>
      shopifyUpdateListingQueue.add(
        "shopify-update-listing",
        { listingId: l.id, price: l.salePrice ?? 0, qty: 0, pause: true },
        { jobId: `pause-shopify-listing-${l.id}` }
      )
    )
  );
  await prisma.shopifyListing.updateMany({
    where: { productId: depotProductId, status: "active" },
    data: { status: "paused", currentQty: 0 },
  });
  return listings.length;
}

/**
 * Tedarikçiyi seçer, Shopify listelemelerini yeniden fiyatlar/açar ya da durdurur.
 * ali: AliExpress maliyeti + stoğu (amazon-poll-product'ta taze tarama; cj-suppliers'ta
 * depodaki son bilinen değer — AliExpress taraması patlasa da CJ değişimi işlensin).
 */
export async function syncShopifyListings(
  depotProductId: string,
  ali: { costUsd: number; shippingUsd: number; stockStatus: AliStockStatus; stockQty: number | null },
  log: Log
): Promise<void> {
  const listings = await prisma.shopifyListing.findMany({
    where: { productId: depotProductId, ...SYNCABLE_LISTING },
    select: { id: true, salePrice: true, currentQty: true, status: true },
  });
  if (listings.length === 0) return;

  const suppliers = await prisma.productSupplier.findMany({
    where: { depotProductId, provider: "cj" },
    select: {
      id: true,
      costUsd: true,
      shippingUsd: true,
      stockStatus: true,
      stockQty: true,
      lastCheckedAt: true,
      lastError: true,
    },
  });
  const now = new Date();
  const cjOptions = suppliers
    // Kargo ücreti / ürün fiyatı bilinmeyen tedarikçi maliyeti eksik hesaplanır → seçilmez
    .filter((s) => s.shippingUsd !== null && s.costUsd > 0)
    .map((s) => ({
      supplierId: s.id,
      // Eski ya da hatalı CJ verisine güvenilmez: stok "var" görünse de satılamaz sayılır (oversell)
      listingQty: isCjDataFresh(s.lastCheckedAt, s.lastError, now)
        ? determineAmazonQty(s.stockStatus as AliStockStatus, s.stockQty)
        : 0,
      totalCostUsd: s.costUsd + (s.shippingUsd ?? 0),
    }));
  const bestCj = pickBestCjSupplier(cjOptions);

  const prices = listings.map((l) => l.salePrice).filter((p): p is number => p !== null && p > 0);
  const currentSalePrice = prices.length > 0 ? Math.max(...prices) : null;

  const aliSide = {
    listingQty: determineAmazonQty(ali.stockStatus, ali.stockQty),
    totalCostUsd: ali.costUsd + ali.shippingUsd,
  };
  const decision = chooseShopifySource(aliSide, bestCj, currentSalePrice);

  await prisma.amazonDepotProduct.update({
    where: { id: depotProductId },
    data: { shopifySupplierId: decision.supplierId },
  });

  if (decision.source === "none") {
    const paused = await pauseShopifyListings(depotProductId);
    log(`Shopify: tedarikçi yok (${decision.reason}) — ${paused} listing durduruldu`);
    return;
  }

  const qty = decision.source === "cj" ? (bestCj?.listingQty ?? 0) : aliSide.listingQty;
  const pricing = calculateShopifyPrice(decision.totalCostUsd, 0);
  let updated = 0;
  for (const l of listings) {
    const wasPaused = l.status === "paused";
    const priceChanged = isSignificantChange(l.salePrice, pricing.salePrice);
    if (!wasPaused && !priceChanged && l.currentQty === qty) continue;
    updated += 1;
    await shopifyUpdateListingQueue.add(
      "shopify-update-listing",
      { listingId: l.id, price: pricing.salePrice, qty },
      { jobId: `shopify-update-listing-${l.id}-${Date.now()}` }
    );
  }
  log(`Shopify: kaynak=${decision.source} | $${pricing.salePrice.toFixed(2)} qty=${qty} | güncelle=${updated}`);
}
