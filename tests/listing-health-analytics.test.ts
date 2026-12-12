import { describe, expect, it } from "vitest";
import {
  buildTrafficUrl,
  laDateKey,
  normalizeCtrPct,
  parseSellerStandards,
  parseTrafficReport,
  programForMarketplace,
  trafficDateRange,
} from "@/lib/ebay/analytics";

describe("trafik URL'i", () => {
  const range = { start: "20261112", end: "20261211" };
  it("doküman biçimini üretir: listing_ids {a|b}, marketplace, date_range", () => {
    const url = buildTrafficUrl(["123456789012", "223456789012"], "EBAY_US", range);
    expect(url).toContain("/sell/analytics/v1/traffic_report?");
    expect(url).toContain("dimension=LISTING");
    expect(url).toContain("metric=LISTING_IMPRESSION_TOTAL,LISTING_VIEWS_TOTAL,CLICK_THROUGH_RATE,TRANSACTION");
    expect(url).toContain("filter=listing_ids:%7B123456789012|223456789012%7D,marketplace_ids:%7BEBAY_US%7D,date_range:%5B20261112..20261211%5D");
  });
  it("200'den fazla ID'yi reddeder", () => {
    const ids = Array.from({ length: 201 }, (_, i) => String(100000000000 + i));
    expect(() => buildTrafficUrl(ids, "EBAY_US", range)).toThrow();
  });
  it("sayısal olmayan ID'leri (enjeksiyon) filtreler", () => {
    const url = buildTrafficUrl(["123456789012", "12};drop", "abc"], "EBAY_US", range);
    expect(url).toContain("listing_ids:%7B123456789012%7D");
    expect(() => buildTrafficUrl(["abc"], "EBAY_US", range)).toThrow();
  });
  it("bilinmeyen pazarda marketplace filtresini atlar", () => {
    expect(buildTrafficUrl(["123456789012"], "EBAY_XX", range)).not.toContain("marketplace_ids");
  });
});

describe("tarih aralığı", () => {
  it("LA günü; bitiş dün, 30 günlük pencere", () => {
    expect(laDateKey(new Date("2026-12-12T05:00:00Z"))).toBe("20261211"); // LA'da hâlâ 11 Aralık
    const r = trafficDateRange(new Date("2026-12-12T15:00:00Z"));
    expect(r.end).toBe("20261211");
    expect(r.start).toBe("20261112");
  });
});

describe("parseTrafficReport", () => {
  const report = {
    header: {
      metrics: [
        { key: "LISTING_IMPRESSION_TOTAL" },
        { key: "LISTING_VIEWS_TOTAL" },
        { key: "CLICK_THROUGH_RATE" },
        { key: "TRANSACTION" },
      ],
    },
    records: [
      {
        dimensionValues: [{ value: "123456789012", applicable: true }],
        metricValues: [
          { value: 400, applicable: true },
          { value: 8, applicable: true },
          { value: 2, applicable: true },
          { value: 1, applicable: true },
        ],
      },
      {
        dimensionValues: [{ value: 223456789012 }],
        metricValues: [{ value: 12 }, { value: 0 }, { applicable: false }, { value: 0 }],
      },
      { dimensionValues: [{ value: "bozuk" }], metricValues: [] },
    ],
  };
  it("sütunları header sırasına göre eşler", () => {
    const rows = parseTrafficReport(report);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ listingId: "123456789012", impressions: 400, views: 8, transactions: 1, ctrPct: 2 });
    expect(rows[1].impressions).toBe(12);
    expect(rows[1].ctrPct).toBe(0);
  });
  it("sütun sırası farklıysa da doğru okur", () => {
    const rows = parseTrafficReport({
      header: { metrics: [{ key: "TRANSACTION" }, { key: "LISTING_IMPRESSION_TOTAL" }] },
      records: [{ dimensionValues: [{ value: "123456789012" }], metricValues: [{ value: 3 }, { value: 77 }] }],
    });
    expect(rows[0].transactions).toBe(3);
    expect(rows[0].impressions).toBe(77);
  });
  it("bozuk/boş yanıtta güvenle boş döner", () => {
    expect(parseTrafficReport(null)).toEqual([]);
    expect(parseTrafficReport("x")).toEqual([]);
    expect(parseTrafficReport({ records: "yanlış" })).toEqual([]);
    expect(parseTrafficReport({})).toEqual([]);
  });
});

describe("normalizeCtrPct", () => {
  it("yüzde olarak gelen değeri korur", () => {
    expect(normalizeCtrPct(2, 400, 8)).toBe(2);
  });
  it("kesir olarak gelen değeri yüzdeye çevirir", () => {
    expect(normalizeCtrPct(0.02, 400, 8)).toBe(2);
  });
  it("API değeri yoksa türetir; ikisi de yoksa null", () => {
    expect(normalizeCtrPct(null, 400, 8)).toBe(2);
    expect(normalizeCtrPct(null, 0, 0)).toBeNull();
  });
});

describe("parseSellerStandards", () => {
  const profile = {
    standardsLevel: "ABOVE_STANDARD",
    program: "PROGRAM_US",
    cycle: { cycleType: "CURRENT", evaluationMonth: "2026-11" },
    metrics: [
      { metricKey: "MIN_TXN_COUNT", value: 720 },
      { metricKey: "DEFECTIVE_TRANSACTION_RATE", value: { value: "0.14", numerator: 1, denominator: 720 } },
      { metricKey: "CLAIMS_SAF_RATE", value: { value: "0.00", numerator: 0, denominator: 720 } },
      { metricKey: "SHIPPING_MISS_RATE", value: { value: "0.91", numerator: 3, denominator: 329 } },
      { metricKey: "VALID_TRACKING_UPLOADED_WITHIN_HANDLING_RATE", value: { value: "99.07", numerator: 107, denominator: 108 } },
    ],
  };
  it("seviye ve oranları sayıya çevirir", () => {
    const r = parseSellerStandards(profile)!;
    expect(r.level).toBe("ABOVE_STANDARD");
    expect(r.metrics).toEqual({
      defectRatePct: 0.14,
      defectCount: 1,
      casesRatePct: 0,
      casesCount: 0,
      lateShipmentRatePct: 0.91,
      lateShipmentCount: 3,
      trackingRatePct: 99.07,
      transactions: 720,
      evaluationMonth: "2026-11",
    });
  });
  it("eksik metriklerde null döner, bilinmeyen seviyeyi yok sayar", () => {
    const r = parseSellerStandards({ standardsLevel: "WEIRD", metrics: [] })!;
    expect(r.level).toBeNull();
    expect(r.metrics.defectRatePct).toBeNull();
  });
  it("tamamen bozuk yanıt null", () => {
    expect(parseSellerStandards(42)).toBeNull();
  });
});

describe("programForMarketplace", () => {
  it("pazarı eBay programına eşler", () => {
    expect(programForMarketplace("EBAY_US")).toBe("PROGRAM_US");
    expect(programForMarketplace("EBAY_GB")).toBe("PROGRAM_UK");
    expect(programForMarketplace("EBAY_DE")).toBe("PROGRAM_DE");
    expect(programForMarketplace("EBAY_AU")).toBe("PROGRAM_GLOBAL");
  });
});
