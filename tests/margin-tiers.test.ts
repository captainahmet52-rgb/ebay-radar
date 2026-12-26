import { describe, expect, it } from "vitest";
import { parseMarginTiers, resolveMarginPct, resolveMarginRate } from "@/lib/margin-tiers";

describe("kademeli kâr marjı", () => {
  it("geçerli artan kademeleri çözer", () => {
    const tiers = [{ upTo: 10, marginPct: 40 }, { upTo: null, marginPct: 20 }];
    expect(parseMarginTiers(tiers)).toEqual(tiers);
    expect(resolveMarginPct({ uploadMarginTiers: tiers, uploadProfitMarginPct: 15 }, 10)).toBe(40);
    expect(resolveMarginPct({ uploadMarginTiers: tiers }, 10.01)).toBe(20);
  });

  it("bozuk ayar kapalıdır ve yeni ayarsız kullanıcıyı değiştirmez", () => {
    expect(parseMarginTiers(null)).toBeNull();
    expect(parseMarginTiers([{ upTo: 10, marginPct: 20 }])).toBeNull();
    expect(resolveMarginPct({ uploadProfitMarginPct: null, uploadMarginTiers: null }, 10)).toBeNull();
    expect(resolveMarginPct({ uploadProfitMarginPct: 25, uploadMarginTiers: null }, 10)).toBe(25);
  });

  it("yüzde ayarlarını oran olarak çözer, fallback oranını olduğu gibi korur", () => {
    expect(resolveMarginRate({ listingMarginPct: 25, settings: null, amazonCost: 10, fallbackRate: 0.2 })).toBe(0.25);
    expect(resolveMarginRate({ listingMarginPct: null, settings: { uploadProfitMarginPct: 30 }, amazonCost: 10, fallbackRate: 0.2 })).toBe(0.3);
    expect(resolveMarginRate({ settings: { uploadMarginTiers: [{ upTo: null, marginPct: 40 }] }, amazonCost: 10, fallbackRate: 0.2 })).toBe(0.4);
    expect(resolveMarginRate({ settings: null, amazonCost: 10, fallbackRate: 0.2 })).toBe(0.2);
    expect(resolveMarginRate({ listingMarginPct: 0, settings: { uploadProfitMarginPct: 30 }, amazonCost: 10, fallbackRate: 0.2 })).toBe(0.3);
  });

  it("çözülen oranı 1'in altında tutar", () => {
    expect(resolveMarginRate({ listingMarginPct: 60, settings: null, amazonCost: 10, fallbackRate: 0.2 })).toBeLessThan(1);
  });
});
