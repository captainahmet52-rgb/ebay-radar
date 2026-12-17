export interface CatalogPriceValues {
  priceTry: number | null;
  priceUsd: number | null;
}

export function hasEtsyCatalogPrice(pricing: CatalogPriceValues | null | undefined, currency: string): boolean {
  const price = currency === "TRY" ? pricing?.priceTry : currency === "USD" ? pricing?.priceUsd : null;
  return typeof price === "number" && Number.isFinite(price) && price > 0;
}

export function hasAnyEtsyCatalogPrice(pricing: CatalogPriceValues | null | undefined): boolean {
  return hasEtsyCatalogPrice(pricing, "TRY") || hasEtsyCatalogPrice(pricing, "USD");
}
