import { describe, expect, it } from "vitest";
import {
  AMAZON_STATIC_FEATURES,
  EBAY_STATIC_FEATURES,
  amazonPlanFeatures,
  ebayPlanFeatures,
} from "@/lib/plan-features";
import { AMAZON_PLAN_LIST, PLAN_LIST } from "@/lib/plans";

describe("plan-features", () => {
  it("puts formatted limit lines first for eBay plans", () => {
    const f = ebayPlanFeatures({ productLimit: 1_000, uploadDailyLimit: 400 });
    expect(f[0]).toBe(`${(1000).toLocaleString("tr-TR")} ürün yükleme limiti`);
    expect(f[1]).toBe("Günlük 400 otomatik yükleme");
    expect(f.slice(2)).toEqual([...EBAY_STATIC_FEATURES]);
  });

  it("puts formatted limit lines first for Amazon plans", () => {
    const f = amazonPlanFeatures({ productLimit: 300, uploadDailyLimit: 150 });
    expect(f[0]).toBe("300 ürün yükleme limiti");
    expect(f.slice(2)).toEqual([...AMAZON_STATIC_FEATURES]);
  });

  it("does not mutate shared static lists", () => {
    const before = [...EBAY_STATIC_FEATURES];
    ebayPlanFeatures({ productLimit: 1, uploadDailyLimit: 1 }).push("x");
    expect([...EBAY_STATIC_FEATURES]).toEqual(before);
  });

  it("never promises guaranteed profit", () => {
    const all = [...EBAY_STATIC_FEATURES, ...AMAZON_STATIC_FEATURES].join(" ");
    expect(all).not.toMatch(/hep %\d+ kâr/i);
    expect(all).not.toMatch(/garanti/i);
    expect(EBAY_STATIC_FEATURES).toContain("Otomatik repricer (belirlediğin kâr marjını korur)");
  });

  it("builds a unique, non-empty feature list for every public plan", () => {
    for (const plan of [...PLAN_LIST, ...AMAZON_PLAN_LIST]) {
      for (const f of [ebayPlanFeatures(plan), amazonPlanFeatures(plan)]) {
        expect(f.length).toBeGreaterThan(2);
        expect(new Set(f).size).toBe(f.length);
      }
    }
  });
});
