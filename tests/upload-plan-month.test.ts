import { describe, expect, it } from "vitest";
import {
  accountUploadQuota,
  applyShield,
  daysLeftInMonth,
  effectiveDailyCap,
  limitInListings,
  isShieldActive,
  recommendUploadPlan,
} from "@/lib/ebay/upload-plan";

const mature = { feedbackScore: 500, accountAgeDays: 800, activeListings: 0 };

describe("daysLeftInMonth", () => {
  it("ayın ilk günü tüm günler, son günü 1", () => {
    expect(daysLeftInMonth(new Date("2026-12-01T00:00:00Z"))).toBe(31);
    expect(daysLeftInMonth(new Date("2026-12-31T23:00:00Z"))).toBe(1);
    expect(daysLeftInMonth(new Date("2026-02-10T12:00:00Z"))).toBe(19);
  });
});

// eBay adedi sayar (1 ilan = 1 adet): yorumlardaki "limit" ve "oda" ilan cinsindendir
describe("recommendUploadPlan — takvim ayı", () => {
  it("kalan oda ayın kalan gününe bölünür; en küçük olan kazanır", () => {
    // limit 1000 ilan → oda 900, taban 20; /30 = 30 → 20. Ayın son günü ceil(900/1)=900 → yine 20.
    const early = recommendUploadPlan({ ...mature, limitQty: 1000, limitAmount: null, now: new Date("2026-12-01T00:00:00Z") });
    const late = recommendUploadPlan({ ...mature, limitQty: 1000, limitAmount: null, now: new Date("2026-12-31T00:00:00Z") });
    expect(early.daily).toBe(20);
    expect(late.daily).toBe(20);
    expect(early.monthlyCap).toBe(30); // ceil(900/31)
    expect(late.monthlyCap).toBe(900);
  });

  it("31 günlük ayda eski /30 kuralından DAHA KÜÇÜK sonuç verebilir (min kuralı)", () => {
    // limit 1100 ilan → oda 990; eski: floor(990/30)=33 → taban 40 → 33; takvim: ceil(990/31)=32 → 32
    const r = recommendUploadPlan({ ...mature, limitQty: 1100, limitAmount: null, now: new Date("2026-12-01T00:00:00Z") });
    expect(r.daily).toBe(32);
    expect(r.reasonTr).toContain("kalan aylık limitine göre");
  });

  it("oda ≥1 ise en az 1, oda <1 ise 0", () => {
    const one = recommendUploadPlan({ ...mature, limitQty: 50, activeListings: 44, limitAmount: null, now: new Date("2026-12-31T00:00:00Z") });
    expect(one.daily).toBe(1);
    const none = recommendUploadPlan({ ...mature, limitQty: 50, activeListings: 45, limitAmount: null });
    expect(none.daily).toBe(0);
  });

  it("limit bilinmiyorsa monthlyCap null", () => {
    expect(recommendUploadPlan({ ...mature, limitQty: null, limitAmount: null }).monthlyCap).toBeNull();
  });
});

describe("tutar limiti", () => {
  it("limitInListings: tutar adetten önce doluyorsa tutar bağlayıcı", () => {
    const lim = (limitQty: number | null, limitAmount: number | null, avgEbayPrice: number | null) => {
      const { qty, binding } = limitInListings({ limitQty, limitAmount, avgEbayPrice, activeListings: 0 });
      return { qty, binding };
    };
    expect(lim(1000, 5000, 25)).toEqual({ qty: 200, binding: "amount" });
    expect(lim(100, 50000, 25)).toEqual({ qty: 100, binding: "qty" });
    expect(lim(100, 5000, null)).toEqual({ qty: 100, binding: "qty" });
    expect(lim(null, null, 20)).toEqual({ qty: null, binding: null });
    expect(lim(null, 2000, 20)).toEqual({ qty: 100, binding: "amount" });
  });

  it("öneri tutar limitine göre düşer ve açıklamada belirtilir", () => {
    const withAmount = recommendUploadPlan({
      ...mature, limitQty: 1000, limitAmount: 5000, avgEbayPrice: 25, now: new Date("2026-12-01T00:00:00Z"),
    });
    // tutar limiti 200 ilana yeter → oda 180 → min(floor(180/30)=6, ceil(180/31)=6)
    expect(withAmount.binding).toBe("amount");
    expect(withAmount.daily).toBe(6);
    expect(withAmount.reasonTr).toContain("tutar limitin adet limitinden önce doluyor");
    const noAmount = recommendUploadPlan({ ...mature, limitQty: 1000, limitAmount: 5000, now: new Date("2026-12-01T00:00:00Z") });
    expect(noAmount.binding).toBe("qty");
    expect(noAmount.daily).toBe(20);
  });

  it("accountUploadQuota tutar odasını da uygular", () => {
    const q = accountUploadQuota({
      storeRemaining: 100, dailyRemaining: 100, limitQty: 1000, activeListings: 80, limitAmount: 2500, avgEbayPrice: 25,
    });
    // etkin adet 100 → oda floor(90) − 80 = 10
    expect(q).toBe(10);
  });
});

describe("Hesap Kalkanı", () => {
  it("applyShield: normal aynı, careful yarı (aşağı), paused 0", () => {
    expect(applyShield(10, "normal")).toBe(10);
    expect(applyShield(10, null)).toBe(10);
    expect(applyShield(11, "careful")).toBe(5);
    expect(applyShield(1, "careful")).toBe(0);
    expect(applyShield(10, "paused")).toBe(0);
    expect(isShieldActive("careful")).toBe(true);
    expect(isShieldActive("normal")).toBe(false);
  });

  it("effectiveDailyCap kalkanı uygular ve kaynağı korur", () => {
    const acc = { dailyUploadLimit: 20, recommendedDailyUpload: 8 };
    expect(effectiveDailyCap({ ...acc, shieldMode: "careful" }, 50)).toEqual({ cap: 10, source: "manual", shielded: true });
    expect(effectiveDailyCap({ ...acc, shieldMode: "paused" }, 50)).toEqual({ cap: 0, source: "manual", shielded: true });
    expect(effectiveDailyCap({ dailyUploadLimit: null, recommendedDailyUpload: 8, shieldMode: "careful" }, 50)).toEqual({
      cap: 4, source: "recommended", shielded: true,
    });
    expect(effectiveDailyCap({ dailyUploadLimit: null, recommendedDailyUpload: null, shieldMode: "normal" }, 50)).toEqual({
      cap: 50, source: "user", shielded: false,
    });
  });

  it("accountUploadQuota: paused her koşulda 0 (ortak havuz dahil)", () => {
    const common = { storeRemaining: 100, dailyRemaining: Number.POSITIVE_INFINITY, limitQty: null, activeListings: 0 };
    expect(accountUploadQuota({ ...common, shieldMode: "paused" })).toBe(0);
    expect(accountUploadQuota({ ...common, shieldMode: "careful" })).toBe(100);
  });

  it("accountUploadQuota: eBay aylık limit duraklaması tarihine kadar 0, sonra normal", () => {
    const common = { storeRemaining: 100, dailyRemaining: Number.POSITIVE_INFINITY, limitQty: null, activeListings: 0 };
    expect(accountUploadQuota({ ...common, limitPausedUntil: new Date(Date.now() + 86_400_000) })).toBe(0);
    expect(accountUploadQuota({ ...common, limitPausedUntil: new Date(Date.now() - 1000) })).toBe(100);
  });
});

describe("allocateEvenly", () => {
  it("toplamı eşit paylaştırır, tavanı aşmaz, artanı diğerlerine verir", async () => {
    const { allocateEvenly } = await import("@/lib/ebay/upload-plan");
    expect(allocateEvenly([10, 10], 6)).toEqual([3, 3]);
    expect(allocateEvenly([2, 10], 8)).toEqual([2, 6]);
    expect(allocateEvenly([5, 5], 100)).toEqual([5, 5]);
    expect(allocateEvenly([3, 3, 3], 7)).toEqual([3, 2, 2]);
    expect(allocateEvenly([0, 4], 3)).toEqual([0, 3]);
    expect(allocateEvenly([], 5)).toEqual([]);
    expect(allocateEvenly([4, 4], 0)).toEqual([0, 0]);
  });
});
