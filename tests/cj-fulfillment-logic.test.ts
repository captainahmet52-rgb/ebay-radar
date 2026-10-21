import { describe, test, expect } from "vitest";
import {
  cjOrderNumberFor,
  fulfillmentChargeUsd,
  isEligibleForAutoFulfill,
  planCjOrder,
  toCjShippingAddress,
  trackingFromCjOrder,
} from "@/lib/cj/fulfillment-logic";

const supplierUS = { vid: "V1", logisticName: "USPS+", fromCountryCode: "US", sellable: true };

describe("isEligibleForAutoFulfill", () => {
  const base = { autoFulfillEnabled: true, financialStatus: "PAID", stockIssueStatus: null, cancelled: false };

  test("ödenmiş, sorunsuz sipariş ve satıcı otomatik siparişi açmışsa uygun", () => {
    expect(isEligibleForAutoFulfill(base)).toBe(true);
  });

  test("satıcı açmadıysa ASLA (bakiyesinden izinsiz para harcanmaz)", () => {
    expect(isEligibleForAutoFulfill({ ...base, autoFulfillEnabled: false })).toBe(false);
  });

  test("ödenmemiş / iade edilmiş / iptal / stok sorunlu sipariş verilmez", () => {
    expect(isEligibleForAutoFulfill({ ...base, financialStatus: "PENDING" })).toBe(false);
    expect(isEligibleForAutoFulfill({ ...base, financialStatus: "REFUNDED" })).toBe(false);
    expect(isEligibleForAutoFulfill({ ...base, cancelled: true })).toBe(false);
    expect(isEligibleForAutoFulfill({ ...base, stockIssueStatus: "open" })).toBe(false);
  });

  test("stok sorunu çözüldüyse / stok döndüyse verilebilir", () => {
    expect(isEligibleForAutoFulfill({ ...base, stockIssueStatus: "restocked" })).toBe(true);
    expect(isEligibleForAutoFulfill({ ...base, stockIssueStatus: "restocked" })).toBe(true);
    // satıcı sorunu kendisi çözdüyse (elle vermiş olabilir) otomatik verilmez
    expect(isEligibleForAutoFulfill({ ...base, stockIssueStatus: "resolved" })).toBe(false);
  });
});

describe("planCjOrder", () => {
  test("tüm kalemler CJ'den ve aynı depodansa tek CJ siparişi", () => {
    const plan = planCjOrder([
      { quantity: 2, storeLineItemId: "L1", supplier: supplierUS },
      { quantity: 1, storeLineItemId: "L2", supplier: { ...supplierUS, vid: "V2" } },
    ]);
    expect(plan).toEqual({
      ok: true,
      fromCountryCode: "US",
      logisticName: "USPS+",
      products: [
        { vid: "V1", quantity: 2, storeLineItemId: "L1" },
        { vid: "V2", quantity: 1, storeLineItemId: "L2" },
      ],
    });
  });

  test("CJ'ye bağlı olmayan kalem varsa otomatik verilmez (satıcı elle verir)", () => {
    expect(planCjOrder([{ quantity: 1, storeLineItemId: "L1", supplier: null }])).toEqual({ ok: false, reason: "not_cj" });
  });

  test("tedarikçide stok yoksa verilmez", () => {
    expect(planCjOrder([{ quantity: 1, storeLineItemId: "L1", supplier: { ...supplierUS, sellable: false } }])).toEqual({
      ok: false,
      reason: "out_of_stock",
    });
  });

  test("farklı depolardan kalemler tek siparişte birleşemez", () => {
    expect(
      planCjOrder([
        { quantity: 1, storeLineItemId: "L1", supplier: supplierUS },
        { quantity: 1, storeLineItemId: "L2", supplier: { ...supplierUS, vid: "V2", fromCountryCode: "CN" } },
      ])
    ).toEqual({ ok: false, reason: "mixed_warehouses" });
  });

  test("boş sipariş verilmez", () => {
    expect(planCjOrder([])).toEqual({ ok: false, reason: "not_cj" });
  });
});

describe("fulfillmentChargeUsd", () => {
  test("CJ tutarı + hizmet payı, kuruşa yuvarlı", () => {
    expect(fulfillmentChargeUsd(10, 0)).toBe(10);
    expect(fulfillmentChargeUsd(10.005, 0)).toBe(10.01);
    expect(fulfillmentChargeUsd(20, 5)).toBe(21);
  });
  test("geçersiz tutar 0 sayılmaz — hata", () => {
    expect(() => fulfillmentChargeUsd(0, 0)).toThrow();
    expect(() => fulfillmentChargeUsd(Number.NaN, 0)).toThrow();
  });
});

describe("toCjShippingAddress", () => {
  const addr = {
    name: "Jane Doe",
    address1: "3419 Broadmoor Blvd",
    address2: "Apt 2",
    city: "Huber Heights",
    provinceCode: "OH",
    province: "Ohio",
    zip: "45424",
    countryCodeV2: "US",
    country: "United States",
    phone: "+1 937 555 0100",
  };

  test("Shopify adresi CJ alanlarına çevrilir", () => {
    expect(toCjShippingAddress(addr, "jane@example.com")).toEqual({
      ok: true,
      address: {
        shippingCustomerName: "Jane Doe",
        shippingAddress: "3419 Broadmoor Blvd",
        shippingAddress2: "Apt 2",
        shippingCity: "Huber Heights",
        shippingProvince: "OH",
        shippingZip: "45424",
        shippingCountryCode: "US",
        shippingCountry: "United States",
        shippingPhone: "+1 937 555 0100",
        email: "jane@example.com",
      },
    });
  });

  test("zorunlu alan eksikse sipariş verilmez (yanlış adrese kargo gitmesin)", () => {
    expect(toCjShippingAddress({ ...addr, address1: "" }, null)).toEqual({ ok: false, missing: ["address1"] });
    expect(toCjShippingAddress(null, null)).toEqual({ ok: false, missing: ["address"] });
  });
});

describe("cjOrderNumberFor", () => {
  test("aynı sipariş için hep aynı numara (CJ tarafında çift sipariş engeli)", () => {
    expect(cjOrderNumberFor("ckabc123")).toBe("LA-ckabc123");
    expect(cjOrderNumberFor("ckabc123", 0)).toBe("LA-ckabc123");
  });

  test("önceki CJ siparişi silindiyse yeni deneme yeni numara alır", () => {
    expect(cjOrderNumberFor("ckabc123", 2)).toBe("LA-ckabc123-2");
  });
});

describe("trackingFromCjOrder", () => {
  test("takip numarası geldiyse döner", () => {
    expect(trackingFromCjOrder({ orderStatus: "SHIPPED", trackNumber: "92612903", logisticName: "USPS+" })).toEqual({
      number: "92612903",
      company: "USPS+",
    });
  });
  test("henüz yoksa null", () => {
    expect(trackingFromCjOrder({ orderStatus: "UNSHIPPED", trackNumber: "", logisticName: "USPS+" })).toBeNull();
    expect(trackingFromCjOrder(null)).toBeNull();
  });
});
