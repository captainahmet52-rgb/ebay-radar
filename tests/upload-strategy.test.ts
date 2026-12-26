import { describe, expect, it } from "vitest";
import {
  amazonRangeForEbayBand,
  depotOrderBy,
  ebayPriceForAmazon,
  isInEbayBand,
  isPriceRangeValid,
  isPriorityActive,
  nextDailyTarget,
  normalizeCategories,
  priorityUntilFrom,
  pricingFormulaTr,
  sanitizeKeyword,
  strategyHintTr,
  uploadProfileSchema,
  type AutoIncreaseSettings,
  type PricingParams,
} from "@/lib/ebay/upload-strategy";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";

const US: PricingParams = {
  marketplace: EBAY_MARKETPLACES.EBAY_US,
  commission: 0.136,
  margin: 0.2,
  extraRate: 0.0155,
  extraSourceFixed: 0,
  ebayPerSource: 1,
};

describe("ebayPriceForAmazon / amazonRangeForEbayBand", () => {
  it("kademeli fiyat bandı aralığı 1–200$ içindeki hiçbir uygun maliyeti dışarıda bırakmaz", () => {
    const tiers = [{ upTo: 20, marginPct: 10 }, { upTo: 60, marginPct: 30 }, { upTo: null, marginPct: 15 }];
    const params: PricingParams = { ...US, marginTiers: tiers };
    const range = amazonRangeForEbayBand(15, 25, params);
    for (let cost = 1; cost <= 200; cost += 0.1) {
      const price = ebayPriceForAmazon(cost, params) as number;
      if (price >= 15 && price <= 25) {
        expect(cost).toBeGreaterThanOrEqual(range.minAmazon as number);
        expect(cost).toBeLessThanOrEqual(range.maxAmazon as number);
      }
    }
  });
  it("gerçek fiyat formülüyle aynı sonucu verir ve maliyetle artar", () => {
    const a = ebayPriceForAmazon(10, US) as number;
    const b = ebayPriceForAmazon(20, US) as number;
    expect(a).toBeGreaterThan(10);
    expect(b).toBeGreaterThan(a);
  });

  it("geçersiz komisyon+marj (≥1) null döner, fırlatmaz", () => {
    expect(ebayPriceForAmazon(10, { ...US, margin: 0.95 })).toBeNull();
  });

  it("eBay bandı → Amazon aralığı: uçlardaki ürünlerin fiyatı banda düşer", () => {
    const { minAmazon, maxAmazon } = amazonRangeForEbayBand(15, 25, US);
    expect(minAmazon).not.toBeNull();
    expect(maxAmazon).not.toBeNull();
    const lowPrice = ebayPriceForAmazon(minAmazon as number, US) as number;
    const highPrice = ebayPriceForAmazon(maxAmazon as number, US) as number;
    expect(lowPrice).toBeGreaterThanOrEqual(15 - 0.02);
    expect(highPrice).toBeLessThanOrEqual(25 + 0.02);
    // aralığın hemen dışı banda girmez
    expect(ebayPriceForAmazon((minAmazon as number) - 0.5, US) as number).toBeLessThan(15);
    expect(ebayPriceForAmazon((maxAmazon as number) + 0.5, US) as number).toBeGreaterThan(25);
  });

  it("sınırsız uç null kalır ($60+)", () => {
    const r = amazonRangeForEbayBand(60, null, US);
    expect(r.minAmazon).not.toBeNull();
    expect(r.maxAmazon).toBeNull();
    expect(amazonRangeForEbayBand(null, null, US)).toEqual({ minAmazon: null, maxAmazon: null });
  });

  it("slack aralığı genişletir", () => {
    const tight = amazonRangeForEbayBand(15, 25, US, 0);
    const wide = amazonRangeForEbayBand(15, 25, US, 0.1);
    expect(wide.minAmazon as number).toBeLessThan(tight.minAmazon as number);
    expect(wide.maxAmazon as number).toBeGreaterThan(tight.maxAmazon as number);
  });

  it("kur çarpanı (GBP→USD gibi) aralığı kaydırır", () => {
    const usd = amazonRangeForEbayBand(15, 25, US);
    const cheaperSource = amazonRangeForEbayBand(15, 25, { ...US, ebayPerSource: 1.25 });
    expect(cheaperSource.maxAmazon as number).toBeLessThan(usd.maxAmazon as number);
  });

  it("geçersiz fiyat parametresinde aralık null (süzme yapılmaz)", () => {
    expect(amazonRangeForEbayBand(10, 20, { ...US, margin: 0.95 })).toEqual({ minAmazon: null, maxAmazon: null });
  });
});

describe("isInEbayBand", () => {
  it("açık uçları ve null fiyatı doğru işler", () => {
    expect(isInEbayBand(12, 10, 15)).toBe(true);
    expect(isInEbayBand(9.99, 10, 15)).toBe(false);
    expect(isInEbayBand(70, 60, null)).toBe(true);
    expect(isInEbayBand(null, null, null)).toBe(false);
    expect(isInEbayBand(5, null, null)).toBe(true);
  });
});

describe("pricingFormulaTr", () => {
  it("komisyon, marj ve sabit ücreti içerir", () => {
    const t = pricingFormulaTr(US);
    expect(t).toContain("kâr marjı %20");
    expect(t).toContain("$0,3");
    expect(t).toContain("eBay ücretleri");
  });

  it("ayar yokken metin aynıdır; etkin kademe ve taban kârı belirtir", () => {
    const defaultText = pricingFormulaTr(US);
    expect(defaultText).toBe("eBay fiyatı = (Amazon maliyeti + sipariş başı sabit ücret $0,3–0,4) ÷ (1 − eBay ücretleri %15,2 − kâr marjı %20). Komisyon kategoriye göre birkaç kuruş oynayabilir.");
    expect(defaultText).not.toContain("Kademeli marj");
    expect(defaultText).not.toContain("Satış başına en az");
    expect(pricingFormulaTr({ ...US, minProfit: 2 })).toContain("Satış başına en az $2 net kâr korunur.");
    expect(pricingFormulaTr({ ...US, minProfit: 2 })).not.toContain("Kademeli marj");
  });

  it("minProfit düşük maliyetli üründe uygulanır", () => {
    const params = { ...US, minProfit: 5 };
    const price = ebayPriceForAmazon(1, params) as number;
    expect(price).toBeGreaterThan(ebayPriceForAmazon(1, US) as number);
  });
});

describe("depotOrderBy", () => {
  it("ucuz: fiyat artan; pahalı: fiyat azalan; karışık: rankScore", () => {
    expect(depotOrderBy("cheap")[0]).toEqual({ amazonPrice: "asc" });
    expect(depotOrderBy("expensive")[0]).toEqual({ amazonPrice: "desc" });
    expect(depotOrderBy("mixed")[0]).toEqual({ rankScore: "desc" });
  });
});

describe("strategyHintTr", () => {
  it("yalnız tutar limiti bağlayıcıysa ipucu verir", () => {
    expect(strategyHintTr("mixed", false)).toBeNull();
    expect(strategyHintTr("mixed", true)).toContain("ucuz ürünlerle daha fazla ilan");
    expect(strategyHintTr("expensive", true)).toContain("ucuz ürünlerle daha fazla ilan");
    expect(strategyHintTr("cheap", true)).not.toContain("daha fazla ilan açabilirsin");
  });
});

describe("tema anahtar kelimesi", () => {
  it("joker/kontrol karakterlerini ayıklar, kısa/boşu null yapar", () => {
    expect(sanitizeKeyword("  Christmas  ")).toBe("Christmas");
    expect(sanitizeKeyword("100%_off\\")).toBe("100 off");
    expect(sanitizeKeyword("a")).toBeNull();
    expect(sanitizeKeyword("  ")).toBeNull();
    expect(sanitizeKeyword(null)).toBeNull();
    expect(sanitizeKeyword("x".repeat(100))?.length).toBe(40);
  });

  it("öncelik 7 gün sürer ve süresi dolunca pasifleşir", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    const until = priorityUntilFrom(now);
    expect(until.getTime() - now.getTime()).toBe(7 * 24 * 3600 * 1000);
    expect(isPriorityActive("Christmas", until, now)).toBe(true);
    expect(isPriorityActive("Christmas", until, new Date(until.getTime() + 1))).toBe(false);
    expect(isPriorityActive(null, until, now)).toBe(false);
    expect(isPriorityActive("Christmas", null, now)).toBe(false);
  });
});

describe("nextDailyTarget", () => {
  const base: AutoIncreaseSettings = { enabled: true, everyDays: 3, mode: "add", value: 5, max: 100 };
  const day = 24 * 3600 * 1000;
  const now = new Date("2026-12-12T00:00:00Z");

  it("kapalıysa dokunmaz", () => {
    expect(nextDailyTarget(10, { ...base, enabled: false }, null, now)).toEqual({ target: 10, increased: false, lastAt: undefined });
  });

  it("ilk çalıştırmada yalnız başlangıç noktasını yazar", () => {
    expect(nextDailyTarget(10, base, null, now)).toEqual({ target: 10, increased: false, lastAt: now });
  });

  it("everyDays dolmadan artırmaz", () => {
    const r = nextDailyTarget(10, base, new Date(now.getTime() - 2 * day), now);
    expect(r).toEqual({ target: 10, increased: false, lastAt: undefined });
  });

  it("add: süre dolunca +value, lastAt güncellenir", () => {
    const r = nextDailyTarget(10, base, new Date(now.getTime() - 3 * day), now);
    expect(r).toEqual({ target: 15, increased: true, lastAt: now });
  });

  it("multiply: çarpar ve her zaman en az +1 artar", () => {
    const m: AutoIncreaseSettings = { ...base, mode: "multiply", value: 1.5 };
    expect(nextDailyTarget(10, m, new Date(now.getTime() - 4 * day), now).target).toBe(15);
    expect(nextDailyTarget(1, { ...m, value: 1.01 }, new Date(now.getTime() - 4 * day), now).target).toBe(2);
  });

  it("kullanıcı tavanına ve mutlak 500 tavanına takılır", () => {
    const old = new Date(now.getTime() - 10 * day);
    expect(nextDailyTarget(98, base, old, now).target).toBe(100);
    expect(nextDailyTarget(480, { ...base, max: 9999, value: 100 }, old, now).target).toBe(500);
  });

  it("tavandaysa artırmaz ve elle verilen yüksek hedefi düşürmez", () => {
    const old = new Date(now.getTime() - 10 * day);
    expect(nextDailyTarget(100, base, old, now)).toEqual({ target: 100, increased: false, lastAt: now });
    expect(nextDailyTarget(300, base, old, now).target).toBe(300);
  });
});

describe("uploadProfileSchema", () => {
  it("kısmi güncellemeyi kabul eder", () => {
    expect(uploadProfileSchema.safeParse({ uploadPriceStrategy: "cheap" }).success).toBe(true);
    expect(uploadProfileSchema.safeParse({}).success).toBe(true);
  });

  it("5'ten fazla kategoriyi reddeder", () => {
    const six = ["a", "b", "c", "d", "e", "f"];
    expect(uploadProfileSchema.safeParse({ uploadCategories: six }).success).toBe(false);
    expect(uploadProfileSchema.safeParse({ uploadCategories: six.slice(0, 5) }).success).toBe(true);
  });

  it("negatif fiyat, geçersiz strateji, bilinmeyen alan ve 500 üstü tavanı reddeder", () => {
    expect(uploadProfileSchema.safeParse({ ebayPriceMin: -1 }).success).toBe(false);
    expect(uploadProfileSchema.safeParse({ uploadPriceStrategy: "random" }).success).toBe(false);
    expect(uploadProfileSchema.safeParse({ adRatePct: 5 }).success).toBe(false);
    expect(uploadProfileSchema.safeParse({ autoIncreaseMax: 501 }).success).toBe(false);
    expect(uploadProfileSchema.safeParse({ uploadApprovalMode: "later" }).success).toBe(false);
  });

  it("tema kelimesini temizler (null = temayı sil)", () => {
    const r = uploadProfileSchema.parse({ priorityKeyword: " 50%_off " });
    expect(r.priorityKeyword).toBe("50 off");
    expect(uploadProfileSchema.parse({ priorityKeyword: null }).priorityKeyword).toBeNull();
  });
});

describe("yardımcılar", () => {
  it("fiyat aralığı: min ≤ max veya biri null", () => {
    expect(isPriceRangeValid(5, 10)).toBe(true);
    expect(isPriceRangeValid(10, 5)).toBe(false);
    expect(isPriceRangeValid(null, 5)).toBe(true);
  });

  it("kategoriler tekilleşir, boşlar atılır, en fazla 5 kalır", () => {
    expect(normalizeCategories([" Toys ", "Toys", "", "Home", "A", "B", "C", "D"])).toEqual(["Toys", "Home", "A", "B", "C"]);
  });
});
