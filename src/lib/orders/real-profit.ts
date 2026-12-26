// Gerçekleşen kâr: satış − maliyet − eBay ücreti − reklam ücreti.
import { prisma } from "@/lib/prisma";
import { computeSaleProfit, convertSourceToEbayCurrency } from "@/lib/repricer";
import { isCrossMarket, resolveExtraCosts } from "@/lib/cross-market";
import { convertCurrency } from "@/lib/exchange-rate";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";

export interface ProfitInput {
  soldPrice: number;
  /** Maliyet, eBay pazar para biriminde */
  cost: number;
  feeRate: number;
  ebaySite: string;
  extraRate: number;
  /** Satıcının çapraz pazar yüzdesi (eBay ücreti değil; gerçek ücret varken de düşülür) */
  crossRate: number;
  ebayFeeActual?: number | null;
  soldViaAd?: boolean | null;
  adRatePct?: number | null;
}

export function computeRealProfit(i: ProfitInput): number {
  // Gerçek ücret varken uluslararası/kur ekleri ikinci kez düşülmez
  // shortcut: totalMarketplaceFee reklam ücretini içeriyor mu doğrulanmadı; içermiyor varsayıldı, ilk gerçek reklamlı siparişin ödeme dökümüyle karşılaştır
  const base =
    i.ebayFeeActual != null
      ? i.soldPrice - i.cost - i.ebayFeeActual - i.soldPrice * i.crossRate
      : computeSaleProfit(i.soldPrice, i.cost, i.feeRate, i.ebaySite, i.extraRate).netProfit;
  const adFee = i.soldViaAd && i.adRatePct ? (i.soldPrice * i.adRatePct) / 100 : 0;
  return Math.round((base - adFee) * 100) / 100;
}

/**
 * Siparişin kârını güncel verilerle yeniden yazar. soldPrice yoksa / iptalse / maliyet bilinmiyorsa dokunmaz.
 * clearIfUnknown: elle girilen tutar silindi ve başka maliyet kaynağı yoksa eski kâr boşaltılır.
 */
export async function recomputeOrderProfit(orderId: string, opts: { clearIfUnknown?: boolean } = {}): Promise<void> {
  // Okuma ile yazma arasında girdiler değişirse yazma tutmaz, taze veriyle tekrar denenir
  for (let attempt = 0; attempt < 3; attempt++) {
    const o = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        listing: {
          select: {
            ebaySite: true,
            product: { select: { amazonMarket: true, ebayFeeRate: true } },
            user: { select: { ebayIntlFeePct: true, ebayFxFeePct: true, crossExtraPct: true, crossExtraFixed: true } },
          },
        },
      },
    });
    if (!o || o.soldPrice == null || o.fulfillmentStatus === "cancelled" || !o.listing?.product) return;

    const { product, user } = o.listing;
    const site = o.listing.ebaySite ?? "EBAY_US";
    const market = product.amazonMarket ?? "US";
    const extras = resolveExtraCosts(user, product.amazonMarket, o.listing.ebaySite);

    let cost: number | null = null;
    if (o.amazonPaidTotal != null) {
      cost = await convertSourceToEbayCurrency(o.amazonPaidTotal, market, site);
    } else if ((o.placedBy === "bot" || o.placedBy === "operator") && o.sourceCostUsd != null) {
      cost = await convertCurrency(o.sourceCostUsd + (o.markupUsd ?? 0), "USD", resolveEbayMarketplace(site).currency);
    } else if (o.amazonPriceAtSale != null) {
      cost = await convertSourceToEbayCurrency(o.amazonPriceAtSale + extras.extraSourceFixed, market, site);
    }
    if (cost == null && !opts.clearIfUnknown) return;

    const netProfit =
      cost == null
        ? null
        : computeRealProfit({
            soldPrice: o.soldPrice,
            cost,
            feeRate: product.ebayFeeRate,
            ebaySite: site,
            extraRate: extras.extraRate,
            crossRate: isCrossMarket(product.amazonMarket, o.listing.ebaySite) ? Math.max(0, user?.crossExtraPct ?? 0) / 100 : 0,
            ebayFeeActual: o.ebayFeeActual,
            soldViaAd: o.soldViaAd,
            adRatePct: o.adRatePct,
          });

    const res = await prisma.order.updateMany({
      where: {
        id: orderId,
        fulfillmentStatus: o.fulfillmentStatus,
        soldPrice: o.soldPrice,
        amazonPriceAtSale: o.amazonPriceAtSale,
        amazonPaidTotal: o.amazonPaidTotal,
        sourceCostUsd: o.sourceCostUsd,
        markupUsd: o.markupUsd,
        placedBy: o.placedBy,
        ebayFeeActual: o.ebayFeeActual,
        soldViaAd: o.soldViaAd,
        adRatePct: o.adRatePct,
      },
      data: { netProfit },
    });
    if (res.count > 0) return;
  }
}
