export interface CatalogPriceValues {
  priceTry: number | null;
  priceUsd: number | null;
}

const isPrice = (price: number | null | undefined): price is number => typeof price === "number" && Number.isFinite(price) && price > 0;

/** TL fiyatı girilmemişse dolar fiyatı kurla çevrilir (bkz. etsySalePrice); bu yüzden TL mağazada dolar fiyatı da yeterli. */
export function hasEtsyCatalogPrice(pricing: CatalogPriceValues | null | undefined, currency: string): boolean {
  if (currency === "TRY") return isPrice(pricing?.priceTry) || isPrice(pricing?.priceUsd);
  return currency === "USD" && isPrice(pricing?.priceUsd);
}

export function hasAnyEtsyCatalogPrice(pricing: CatalogPriceValues | null | undefined): boolean {
  return hasEtsyCatalogPrice(pricing, "TRY") || hasEtsyCatalogPrice(pricing, "USD");
}
