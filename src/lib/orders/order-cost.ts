// Siparişin gösterilecek maliyeti (saf) — ekran ve CSV aynı kuralı kullanır; sıra real-profit.ts ile aynı.
export interface CostFields {
  amazonPaidTotal?: number | null;
  amazonPriceAtSale?: number | null;
  sourceCostUsd?: number | null;
  markupUsd?: number | null;
  placedBy?: string | null;
  autoOrderStatus?: string | null;
  orderChargePaidAt?: string | Date | null;
}

const CURRENCY: Record<string, string> = {
  US: "USD", UK: "GBP", GB: "GBP", DE: "EUR", FR: "EUR", IT: "EUR", ES: "EUR", AU: "AUD", CA: "CAD", TR: "TRY",
};

/** Ürünün Amazon pazarının para birimi; pazar bilinmiyorsa eBay pazarınınki. */
export function marketCurrency(amazonMarket?: string | null, ebayMarketplace?: string | null): string {
  return CURRENCY[amazonMarket ?? ""] ?? CURRENCY[ebayMarketplace?.replace("EBAY_", "") ?? ""] ?? "USD";
}

export function orderCost(o: CostFields, currency: string): { value: number; real: boolean; currency: string } | null {
  if (o.amazonPaidTotal != null) return { value: o.amazonPaidTotal, real: true, currency };
  if ((o.placedBy === "bot" || o.placedBy === "operator") && o.sourceCostUsd != null) {
    const real = o.autoOrderStatus === "placed" || !!o.orderChargePaidAt;
    return { value: o.sourceCostUsd + (o.markupUsd ?? 0), real, currency: "USD" };
  }
  if (o.amazonPriceAtSale != null) return { value: o.amazonPriceAtSale, real: false, currency };
  return null;
}
