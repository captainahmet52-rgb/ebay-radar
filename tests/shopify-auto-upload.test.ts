import { describe, expect, it } from "vitest";
import {
  autoUploadSettingsSchema,
  effectiveDailyLimit,
  TRIAL_DAILY_CAP,
  candidateWhere,
  isWithinCost,
  remainingAutoUploads,
  startOfUtcDay,
} from "@/lib/shopify/auto-upload";

describe("remainingAutoUploads", () => {
  it("uses the smaller of the daily allowance and the package room", () => {
    expect(remainingAutoUploads({ dailyLimit: 5, uploadedToday: 2, productLimit: 300, activeListings: 10 })).toBe(3);
    expect(remainingAutoUploads({ dailyLimit: 5, uploadedToday: 0, productLimit: 300, activeListings: 298 })).toBe(2);
  });

  it("never goes negative when a limit is already exceeded", () => {
    expect(remainingAutoUploads({ dailyLimit: 5, uploadedToday: 7, productLimit: 300, activeListings: 0 })).toBe(0);
    expect(remainingAutoUploads({ dailyLimit: 5, uploadedToday: 0, productLimit: 300, activeListings: 320 })).toBe(0);
  });
});

describe("effectiveDailyLimit", () => {
  it("caps trial stores and blocks frozen ones", () => {
    expect(effectiveDailyLimit(20, "active")).toBe(20);
    expect(effectiveDailyLimit(20, "trial")).toBe(TRIAL_DAILY_CAP);
    expect(effectiveDailyLimit(2, "trial")).toBe(2);
    expect(effectiveDailyLimit(20, "frozen")).toBe(0);
  });
});

describe("isWithinCost", () => {
  it("applies the ceiling to product + shipping", () => {
    expect(isWithinCost({ aliCostUsd: 20, aliShippingUsd: 5 }, 30)).toBe(true);
    expect(isWithinCost({ aliCostUsd: 28, aliShippingUsd: 5 }, 30)).toBe(false);
    expect(isWithinCost({ aliCostUsd: 25, aliShippingUsd: 5 }, 30)).toBe(true);
  });
});

describe("startOfUtcDay", () => {
  it("counts the day in UTC", () => {
    expect(startOfUtcDay(new Date("2026-11-16T23:30:00-05:00")).toISOString()).toBe("2026-11-17T00:00:00.000Z");
  });
});

describe("candidateWhere", () => {
  const rules = { autoUploadMinOrders: 100, autoUploadMinRating: 4.5, autoUploadMaxCostUsd: 30 };

  it("only picks sellable, brand-safe, in-stock products not yet in this store", () => {
    const w = candidateWhere("acc1", rules);
    expect(w).toMatchObject({
      status: "active",
      brandSafe: true,
      OR: [{ aliStockStatus: "in_stock" }, { aliStockStatus: "low", aliStockQty: { gte: 3 } }],
      aliOrders: { gte: 100 },
      aliRating: { gte: 4.5 },
      aliCostUsd: { lte: 30 },
      shopifyListings: { none: { shopifyAccountId: "acc1" } },
    });
  });
});

describe("autoUploadSettingsSchema", () => {
  it("accepts values inside the bounds", () => {
    expect(autoUploadSettingsSchema.safeParse({ autoUploadDailyLimit: 10, autoUploadMinRating: 4.2 }).success).toBe(true);
  });

  it("rejects out-of-range or fractional counts", () => {
    expect(autoUploadSettingsSchema.safeParse({ autoUploadDailyLimit: 0 }).success).toBe(false);
    expect(autoUploadSettingsSchema.safeParse({ autoUploadDailyLimit: 500 }).success).toBe(false);
    expect(autoUploadSettingsSchema.safeParse({ autoUploadDailyLimit: 2.5 }).success).toBe(false);
    expect(autoUploadSettingsSchema.safeParse({ autoUploadMinRating: 6 }).success).toBe(false);
    expect(autoUploadSettingsSchema.safeParse({ autoUploadMaxCostUsd: 0 }).success).toBe(false);
  });
});
