import { describe, expect, it } from "vitest";
import { buildProfitBreakdown, parseDemandEvidence, supplyTrustLine, MAX_EVIDENCE } from "@/lib/shopify/why-product";
import { calculateShopifyPrice, resolveShopifyPricingConfig } from "@/lib/shopify/pricing";
import { partitionIntakeItems } from "@/lib/amazon-depot-intake";

const config = resolveShopifyPricingConfig({});
const ev = { source: "Meta reklamı (ABD)", strength: "45 gündür yayında, 3 varyasyon", text: "Stay cool all summer" };

describe("parseDemandEvidence", () => {
  it("keeps valid entries, drops junk, caps the count", () => {
    expect(parseDemandEvidence([ev, { foo: 1 }, null])).toEqual([ev]);
    expect(parseDemandEvidence(Array(9).fill(ev))).toHaveLength(MAX_EVIDENCE);
    expect(parseDemandEvidence(null)).toEqual([]);
    expect(parseDemandEvidence("x")).toEqual([]);
  });
});

describe("buildProfitBreakdown", () => {
  it("splits the price into items that add up to the net profit", () => {
    const pricing = calculateShopifyPrice(10, 2, { config });
    const b = buildProfitBreakdown(pricing, config);
    const sum = b.salePriceUsd - b.productAndShippingUsd - b.paymentFeeUsd - b.adCostUsd;
    expect(Math.abs(sum - b.netProfitUsd)).toBeLessThanOrEqual(0.02);
    expect(b.adCostIsEstimate).toBe(true);
    expect(b.netMarginPct).toBeGreaterThan(0);
  });

  it("flags real ad cost when known", () => {
    const b = buildProfitBreakdown(calculateShopifyPrice(10, 0, { realAdCostUsd: 6, config }), config);
    expect(b.adCostIsEstimate).toBe(false);
    expect(b.adCostUsd).toBe(6);
  });
});

describe("supplyTrustLine", () => {
  it("formats orders and rating", () => {
    expect(supplyTrustLine(1520, 4.76)).toContain("4.8/5");
  });
});

describe("intake demandEvidence", () => {
  const base = {
    aliId: "1", title: "Neck fan", aliCostUsd: 5, aliShippingUsd: 1, aliOrders: 100, aliRating: 4.6, radarScore: 70,
  };

  it("accepts evidence and trims to the max instead of rejecting the product", () => {
    const { valid, rejected } = partitionIntakeItems([{ ...base, demandEvidence: Array(8).fill(ev), searchQuery: "neck fan" }]);
    expect(rejected).toEqual([]);
    expect(valid[0].demandEvidence).toHaveLength(MAX_EVIDENCE);
    expect(valid[0].searchQuery).toBe("neck fan");
  });

  it("still accepts old Radar payloads without evidence", () => {
    const { valid } = partitionIntakeItems([base]);
    expect(valid[0].demandEvidence).toBeUndefined();
  });
});
