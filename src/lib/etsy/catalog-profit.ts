export const ETSY_CATALOG_ESTIMATED_FEE_RATE = 0.15;

export function estimateEtsyCatalogProfit(input: {
  salePriceUsd: number | null | undefined;
  costUsd: number | null | undefined;
  shippingUsd: number | null | undefined;
}) {
  const { salePriceUsd, costUsd, shippingUsd } = input;
  if (salePriceUsd == null || costUsd == null || shippingUsd == null ||
      ![salePriceUsd, costUsd, shippingUsd].every(Number.isFinite) ||
      salePriceUsd <= 0 || costUsd < 0 || shippingUsd < 0) return null;
  const feeUsd = Math.round(salePriceUsd * ETSY_CATALOG_ESTIMATED_FEE_RATE * 100) / 100;
  const profitUsd = Math.round((salePriceUsd - costUsd - shippingUsd - feeUsd) * 100) / 100;
  return { feeUsd, profitUsd };
}
