import { describe, expect, it } from "vitest";
import { accountUploadQuota, limitInListings, recommendUploadPlan, usedSellingLimit } from "@/lib/ebay/upload-plan";

// 28 Aralık 2026'da gerçek bir mağazada eBay'in bildirdiği sayılar
const store = {
  limitQty: 5000, limitAmount: 50000, limitQtyLeft: 4722, limitAmountLeft: 33933.33,
  activeListings: 142, listedQty: 142, avgEbayPrice: 55,
};

describe("eBay limiti ilanı değil adedi sayar", () => {
  it("dolan kısım eBay'in kalan sayısından bulunur", () => {
    const u = usedSellingLimit(store);
    expect(u.qty).toBe(278);
    expect(u.amount).toBeCloseTo(16066.67, 2);
  });

  it("kalan okunmadıysa kendi adetlerimizden hesaplanır", () => {
    expect(usedSellingLimit({ ...store, limitQtyLeft: null, limitAmountLeft: null })).toEqual({ qty: 142, amount: 142 * 55 });
    expect(usedSellingLimit({ limitQty: 100, activeListings: 10 }).qty).toBe(10);
  });

  it("bugün açılanlar eBay'in eski sayısına eklenir", () => {
    const u = usedSellingLimit({ ...store, uploadedToday: 15 });
    expect(u.qty).toBe(293);
    expect(u.amount).toBeCloseTo(16066.67 + 15 * 55, 2);
  });

  it("kalan 0 ise limit doludur, bilinmiyor sayılmaz", () => {
    expect(usedSellingLimit({ ...store, limitQtyLeft: 0 }).qty).toBe(5000);
    expect(accountUploadQuota({ ...store, limitQtyLeft: 0, storeRemaining: 100, dailyRemaining: 100 })).toBe(0);
  });

  it("odası az olan limit bağlayıcıdır, sonuç ilan sayısıdır", () => {
    const r = limitInListings(store);
    expect(r.binding).toBe("amount");
    expect(r.qty).toBeCloseTo(50000 / 55, 5);
    expect(r.used).toBeCloseTo(16066.67 / 55, 2);
    // Tutar limiti büyük ama elle açılan ilanlarla dolmuş: küçük olan değil, dolu olan bağlar
    expect(limitInListings({ limitQty: 100, limitQtyLeft: 100, limitAmount: 50000, limitAmountLeft: 1000, activeListings: 0, avgEbayPrice: 25 }).binding).toBe("amount");
  });

  it("kota limiti aşmaz: yeni ilan 1 adet ve 1 fiyat yer tutar", () => {
    // tutar odası floor((45.000 − 16.066,67) / 55) = 526 ilan
    expect(accountUploadQuota({ ...store, storeRemaining: 999, dailyRemaining: 999 })).toBe(526);
  });

  it("10 adetlik yeni hesap 10 ilanlıktır", () => {
    const p = { limitQty: 10, limitAmount: null, feedbackScore: 0, accountAgeDays: 5 };
    expect(recommendUploadPlan({ ...p, activeListings: 0 }).daily).toBe(1);
    expect(recommendUploadPlan({ ...p, activeListings: 9 }).daily).toBe(0);
  });
});
