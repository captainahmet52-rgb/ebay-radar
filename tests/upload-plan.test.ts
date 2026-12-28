import { describe, expect, it } from "vitest";
import {
  accountAgeDays,
  accountUploadQuota,
  effectiveDailyCap,
  isNearSellingLimit,
  limitSummaryTr,
  maxUploadsByRoom,
  recommendUploadPlan,
  recommendationLineTr,
} from "@/lib/ebay/upload-plan";

// Olgun hesap: yeni-hesap tavanı devreye girmesin
const mature = { feedbackScore: 500, accountAgeDays: 800, activeListings: 0 };

describe("recommendUploadPlan — taban tablo", () => {
  it("limit bilinmiyorsa günde 3 (tier unknown)", () => {
    const r = recommendUploadPlan({ ...mature, limitQty: null, limitAmount: null });
    expect(r).toMatchObject({ daily: 3, tier: "unknown", maxItemPriceHint: null });
    expect(r.reasonTr).toContain("günde 3 ürün");
  });

  it("≤250 → 8 (tam limitte oda 225 → 7'ye iner), ≤1000 → 20, >1000 → 40", () => {
    expect(recommendUploadPlan({ ...mature, limitQty: 500, limitAmount: null })).toMatchObject({ daily: 7, tier: "small" });
    expect(recommendUploadPlan({ ...mature, limitQty: 300, limitAmount: null })).toMatchObject({ daily: 4, tier: "small" });
    expect(recommendUploadPlan({ ...mature, limitQty: 2000, limitAmount: null })).toMatchObject({ daily: 20, tier: "medium" });
    expect(recommendUploadPlan({ ...mature, limitQty: 10000, limitAmount: null })).toMatchObject({ daily: 40, tier: "large" });
  });

  it("≤50 → 3 (oda yetiyorsa); tier tiny", () => {
    // 50*0.9 = 45 oda; 45/30 = 1 → oda tavanı devreye girer
    const r = recommendUploadPlan({ ...mature, limitQty: 100, limitAmount: 2500 });
    expect(r.tier).toBe("tiny");
    expect(r.daily).toBe(1);
  });
});

describe("recommendUploadPlan — yeni hesap tavanı", () => {
  it("geri bildirim < 10: ≤250 limitte en çok 5", () => {
    const r = recommendUploadPlan({ limitQty: 500, limitAmount: null, feedbackScore: 3, accountAgeDays: 800, activeListings: 0 });
    expect(r.daily).toBe(5);
    expect(r.reasonTr).toMatch(/^Yeni mağaza/);
  });

  it("90 günden genç hesap: ≤250 → 5", () => {
    const r = recommendUploadPlan({ limitQty: 400, limitAmount: null, feedbackScore: 100, accountAgeDays: 30, activeListings: 0 });
    expect(r.daily).toBe(5);
  });

  it("yeni hesap + ≤50 limit → en çok 3; limit büyükse tavan yok (20 kalır)", () => {
    expect(recommendUploadPlan({ limitQty: null, limitAmount: null, feedbackScore: 0, accountAgeDays: 1, activeListings: 0 }).daily).toBe(3);
    expect(recommendUploadPlan({ limitQty: 1800, limitAmount: null, feedbackScore: 0, accountAgeDays: 1, activeListings: 0 }).daily).toBe(20);
  });

  it("bilinmeyen puan/yaş hesabı yeni saymaz", () => {
    const r = recommendUploadPlan({ limitQty: 500, limitAmount: null, feedbackScore: null, accountAgeDays: null, activeListings: 0 });
    expect(r.daily).toBe(7); // yeni-hesap tavanı (5) yok; yalnız oda tavanı (225/30)
  });
});

describe("recommendUploadPlan — kalan aylık oda tavanı", () => {
  it("daily*30 odaya sığmıyorsa düşürülür", () => {
    // limit 1000 → oda 900-840=60 → floor(60/30)=2
    const r = recommendUploadPlan({ ...mature, limitQty: 2000, limitAmount: null, activeListings: 840 });
    expect(r.daily).toBe(2);
    expect(r.reasonTr).toContain("kalan aylık limitine göre");
  });

  it("oda bittiyse 0 ve durdurma mesajı", () => {
    const r = recommendUploadPlan({ ...mature, limitQty: 2000, limitAmount: null, activeListings: 900 });
    expect(r.daily).toBe(0);
    expect(r.reasonTr).toContain("durduruyoruz");
  });

  it("aktif ilan limiti aşmış olsa da negatif olmaz", () => {
    expect(recommendUploadPlan({ ...mature, limitQty: 200, limitAmount: null, activeListings: 5000 }).daily).toBe(0);
  });

  it("oda ≥1 ilan ama <30 ise taban 1 (küçük limitli satıcı kilitlenmesin)", () => {
    const r = recommendUploadPlan({ ...mature, limitQty: 20, limitAmount: null, activeListings: 0 });
    expect(r.daily).toBe(1);
  });
});

describe("recommendUploadPlan — fiyat ipucu", () => {
  it("limitAmount/limitQty", () => {
    expect(recommendUploadPlan({ ...mature, limitQty: 50, limitAmount: 2500 }).maxItemPriceHint).toBe(50);
  });
  it("biri yoksa null", () => {
    expect(recommendUploadPlan({ ...mature, limitQty: 50, limitAmount: null }).maxItemPriceHint).toBeNull();
    expect(recommendUploadPlan({ ...mature, limitQty: null, limitAmount: 2500 }).maxItemPriceHint).toBeNull();
  });
});

describe("yardımcılar", () => {
  it("accountAgeDays", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    expect(accountAgeDays(new Date("2026-12-02T00:00:00Z"), now)).toBe(10);
    expect(accountAgeDays(null, now)).toBeNull();
  });

  it("isNearSellingLimit: %90 eşiği, bilinmeyen limit false", () => {
    expect(isNearSellingLimit(100, 89)).toBe(false);
    expect(isNearSellingLimit(100, 90)).toBe(true);
    expect(isNearSellingLimit(null, 999)).toBe(false);
  });

  it("maxUploadsByRoom", () => {
    expect(maxUploadsByRoom(100, 50)).toBe(40);
    expect(maxUploadsByRoom(100, 95)).toBe(0);
    expect(maxUploadsByRoom(null, 5)).toBe(Number.POSITIVE_INFINITY);
  });

  it("effectiveDailyCap: elle → öneri → kullanıcı ayarı", () => {
    expect(effectiveDailyCap({ dailyUploadLimit: 7, recommendedDailyUpload: 3 }, 10)).toEqual({ cap: 7, source: "manual", shielded: false });
    expect(effectiveDailyCap({ dailyUploadLimit: null, recommendedDailyUpload: 3 }, 10)).toEqual({ cap: 3, source: "recommended", shielded: false });
    expect(effectiveDailyCap({ dailyUploadLimit: null, recommendedDailyUpload: null }, 10)).toEqual({ cap: 10, source: "user", shielded: false });
  });

  it("effectiveDailyCap: elle 0 verilirse (null değil) öncelik alır", () => {
    expect(effectiveDailyCap({ dailyUploadLimit: 0, recommendedDailyUpload: 3 }, 10).cap).toBe(0);
  });

  it("accountUploadQuota: en küçüğü alır, sonsuz havuzda günlük tavan yok", () => {
    expect(accountUploadQuota({ storeRemaining: 50, dailyRemaining: 3, limitQty: null, activeListings: 0 })).toBe(3);
    expect(accountUploadQuota({ storeRemaining: 2, dailyRemaining: Infinity, limitQty: null, activeListings: 0 })).toBe(2);
    expect(accountUploadQuota({ storeRemaining: 50, dailyRemaining: Infinity, limitQty: 200, activeListings: 85 })).toBe(5);
    expect(accountUploadQuota({ storeRemaining: 50, dailyRemaining: 5, limitQty: 200, activeListings: 95 })).toBe(0);
  });

  it("limitSummaryTr / recommendationLineTr", () => {
    expect(limitSummaryTr(50, 2500, "USD")).toBe("eBay limitin 50 ürün / $2.500");
    expect(limitSummaryTr(null, null, null)).toBeNull();
    expect(
      recommendationLineTr({ recommendedDailyUpload: 3, sellingLimitQty: 50, sellingLimitAmount: 2500, sellingLimitCurrency: "USD" })
    ).toBe("Önerilen: günde 3 ürün (eBay limitin 50 ürün / $2.500)");
    expect(
      recommendationLineTr({ recommendedDailyUpload: null, sellingLimitQty: 50, sellingLimitAmount: null, sellingLimitCurrency: null })
    ).toBeNull();
  });
});
