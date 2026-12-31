import { describe, test, expect } from "vitest";
import { calculateEbayPrice, determineQty, computeSaleProfit } from "@/lib/repricer";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";

describe("calculateEbayPrice — pazar başına ücret/KDV", () => {
  test("minProfit ucuz üründe fiyatı yükseltir, pahalı üründe etkilemez", () => {
    const low = calculateEbayPrice(1, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0, 5);
    expect(low.ebayPrice).toBeGreaterThan(calculateEbayPrice(1).ebayPrice);
    expect(computeSaleProfit(low.ebayPrice, 1, 0.136, "EBAY_US", 0).netProfit).toBeGreaterThanOrEqual(5);
    const expensive = calculateEbayPrice(100, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0, 5);
    expect(expensive.ebayPrice).toBe(calculateEbayPrice(100).ebayPrice);
  });

  test("minProfit 0 eski sonucu korur; 10$ kademesinde net kârı karşılar", () => {
    for (let cost = 1; cost <= 15; cost += 0.25) {
      const old = calculateEbayPrice(cost, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0);
      const zero = calculateEbayPrice(cost, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0, 0);
      expect(zero).toEqual(old);
      const price = calculateEbayPrice(cost, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0, 4).ebayPrice;
      expect(computeSaleProfit(price, cost, 0.136, "EBAY_US", 0).netProfit).toBeGreaterThanOrEqual(4);
    }
  });
  test("kuruş yuvarlaması ve sabit ücret eşiği minProfit'i karşılar", () => {
    for (let cost = 0.5; cost <= 15.0001; cost += 0.01) {
      for (let minProfit = 1; minProfit <= 6; minProfit++) {
        const price = calculateEbayPrice(cost, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0, minProfit).ebayPrice;
        expect(computeSaleProfit(price, cost, 0.136, "EBAY_US", 0).netProfit).toBeGreaterThanOrEqual(minProfit);
      }
    }
  });
  test("US: eski davranışla uyumlu (KDV yok)", () => {
    const r = calculateEbayPrice(100, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US);
    // (100 + 0.40) / (1 - 0.136 - 0.20) ≈ 151.2
    expect(r.ebayPrice).toBeGreaterThan(150);
    expect(r.ebayPrice).toBeLessThan(152);
  });

  test("UK: ücret KDV'si (%20) + düzenleme ücreti fiyatı US'ten yukarı çeker", () => {
    const us = calculateEbayPrice(100, 0.129, 0.2, EBAY_MARKETPLACES.EBAY_US);
    const uk = calculateEbayPrice(100, 0.129, 0.2, EBAY_MARKETPLACES.EBAY_GB);
    expect(uk.ebayPrice).toBeGreaterThan(us.ebayPrice);
  });

  test("komisyon+marj 1'i geçerse hata", () => {
    expect(() => calculateEbayPrice(100, 0.9, 0.2, EBAY_MARKETPLACES.EBAY_US)).toThrow();
  });

  test("extraRate verilince fiyatı yukarı çeker ve NET marj yine hedeflenen olur", () => {
    const noExtra = calculateEbayPrice(100, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0);
    const withExtra = calculateEbayPrice(100, 0.136, 0.2, EBAY_MARKETPLACES.EBAY_US, 0.0455);
    expect(withExtra.ebayPrice).toBeGreaterThan(noExtra.ebayPrice);
    // marginPct her zaman istenen %20 — extraRate marjı YEMEZ, fiyata yansır
    expect(withExtra.marginPct).toBeCloseTo(0.2, 3);
  });
});

describe("computeSaleProfit — gerçekleşen satış kâr kırılımı (verify-order)", () => {
  test("extraRate=0 iken temel ücret modeliyle tutarlı", () => {
    const { netProfit } = computeSaleProfit(151.2, 100, 0.136, "EBAY_US", 0);
    // 151.2 - 100 - (151.2*0.136) - 0.40 ≈ 30.24
    expect(netProfit).toBeGreaterThan(29);
    expect(netProfit).toBeLessThan(31);
  });

  test("extraRate arttıkça net kâr düşer (uluslararası/kur ücreti gerçek zarar)", () => {
    const base = computeSaleProfit(151.2, 100, 0.136, "EBAY_US", 0);
    const withIntl = computeSaleProfit(151.2, 100, 0.136, "EBAY_US", 0.0155);
    expect(withIntl.netProfit).toBeLessThan(base.netProfit);
  });
});

describe("determineQty", () => {
  test("in_stock → 1; stok 1'i aşmaz", () => expect(determineQty("in_stock", 99)).toBe(1));
  test("low ≥3 → 1", () => expect(determineQty("low", 4)).toBe(1));
  test("low <3 → 0", () => expect(determineQty("low", 1)).toBe(0));
  test("out → 0", () => expect(determineQty("out", null)).toBe(0));
});
