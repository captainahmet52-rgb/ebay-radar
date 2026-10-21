import { describe, expect, it } from "vitest";
import {
  calculateShopifyPrice,
  realAdCostPerSale,
  resolveShopifyPricingConfig,
} from "@/lib/shopify/pricing";

// Testler env'den bağımsız: varsayılan ayarlar (net %20, ödeme %3 + $0.30, reklam tahmini %20)
const config = resolveShopifyPricingConfig({});

describe("calculateShopifyPrice", () => {
  it("prices with the estimated ad cost rate when there is no real ad data", () => {
    const r = calculateShopifyPrice(10, 0, { config });
    expect(r.salePrice).toBe(18.99);
    expect(r.adCostSource).toBe("estimate");
    expect(r.adCostUsd).toBe(3.8);
    expect(r.profitBeforeAdsUsd).toBe(8.12);
    expect(r.estimatedProfitUsd).toBe(4.32);
    // reklam sonrası net kâr hedef marjın altına düşmez
    expect(r.estimatedProfitUsd / r.salePrice).toBeGreaterThanOrEqual(config.netMarginRate);
  });

  it("uses the real ad cost per sale when known", () => {
    const r = calculateShopifyPrice(10, 0, { realAdCostUsd: 6, config });
    expect(r.salePrice).toBe(21.99);
    expect(r).toMatchObject({ adCostUsd: 6, adCostSource: "real", estimatedProfitUsd: 5.03 });
  });

  it("raises the price when the supplier cost rises and lowers it when it falls", () => {
    const base = calculateShopifyPrice(10, 2, { config }).salePrice;
    expect(calculateShopifyPrice(12, 2, { config }).salePrice).toBeGreaterThan(base);
    expect(calculateShopifyPrice(8, 2, { config }).salePrice).toBeLessThan(base);
  });

  it("caps the price at the max multiple and flags that ads eat the profit", () => {
    const r = calculateShopifyPrice(10, 0, { realAdCostUsd: 30, config });
    expect(r.salePrice).toBe(39.99);
    expect(r.cappedByMaxPrice).toBe(true);
    expect(r.estimatedProfitUsd).toBeLessThan(0);
  });

  it("never goes below the minimum price", () => {
    expect(calculateShopifyPrice(1, 0, { config }).salePrice).toBe(9.99);
  });
});

describe("resolveShopifyPricingConfig", () => {
  it("reads percentages from env", () => {
    const c = resolveShopifyPricingConfig({ SHOPIFY_NET_MARGIN_PCT: "25", SHOPIFY_AD_COST_ESTIMATE_PCT: "15" });
    expect(c.netMarginRate).toBe(0.25);
    expect(c.adCostEstimateRate).toBe(0.15);
  });

  it("falls back to defaults on invalid values", () => {
    const c = resolveShopifyPricingConfig({ SHOPIFY_NET_MARGIN_PCT: "abc", SHOPIFY_MAX_PRICE_MULTIPLE: "0" });
    expect(c.netMarginRate).toBe(0.2);
    expect(c.maxPriceMultiple).toBe(4);
  });

  it("falls back to safe rates when the rates add up to more than 90%", () => {
    const c = resolveShopifyPricingConfig({ SHOPIFY_NET_MARGIN_PCT: "60", SHOPIFY_AD_COST_ESTIMATE_PCT: "40" });
    expect(c.netMarginRate + c.paymentFeeRate + c.adCostEstimateRate).toBeLessThanOrEqual(0.9);
  });
});

describe("realAdCostPerSale", () => {
  it("returns null until there are enough sales", () => {
    expect(realAdCostPerSale(50, 4, config)).toBeNull();
    expect(realAdCostPerSale(50, 5, config)).toBe(10);
  });

  it("returns null when there is no ad spend", () => {
    expect(realAdCostPerSale(0, 20, config)).toBeNull();
  });
});
