import { describe, expect, it } from "vitest";
import { estimateEtsyCatalogProfit } from "../src/lib/etsy/catalog-profit";

describe("Etsy catalog profit estimate", () => {
  it("subtracts supplier cost, estimated US shipping and the visible 15% fee", () => {
    expect(estimateEtsyCatalogProfit({ salePriceUsd: 34.9, costUsd: 6, shippingUsd: 15 }))
      .toEqual({ feeUsd: 5.24, profitUsd: 8.66 });
  });

  it("does not show a profit when cost or shipping is missing", () => {
    expect(estimateEtsyCatalogProfit({ salePriceUsd: 25, costUsd: null, shippingUsd: 10 })).toBeNull();
    expect(estimateEtsyCatalogProfit({ salePriceUsd: 25, costUsd: 4, shippingUsd: null })).toBeNull();
  });
});
