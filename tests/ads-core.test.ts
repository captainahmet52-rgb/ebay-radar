import { describe, test, expect } from "vitest";
import {
  validateAdRate,
  buildBulkCreatePayload,
  buildCreateCampaignPayload,
  parseBulkCreateResponse,
  mergeOutcomes,
  summarizeAdErrors,
  findCampaignByName,
  campaignIdFromLocation,
  parseAdsTotal,
  adsSkipReason,
  selectSyncWindow,
  AD_BULK_CHUNK,
  AD_CAMPAIGN_NAME,
} from "@/lib/ebay/marketing-core";
import { chunk } from "@/lib/batch";

describe("validateAdRate", () => {
  test("2–15 aralığı geçerli, tek ondalığa yuvarlanır", () => {
    expect(validateAdRate(4)).toBe(4);
    expect(validateAdRate("5.55")).toBe(5.6);
    expect(validateAdRate(2)).toBe(2);
    expect(validateAdRate(15)).toBe(15);
  });
  test("aralık dışı / sayı olmayan → null", () => {
    expect(validateAdRate(1.9)).toBeNull();
    expect(validateAdRate(15.1)).toBeNull();
    expect(validateAdRate("abc")).toBeNull();
    expect(validateAdRate(null)).toBeNull();
    expect(validateAdRate(NaN)).toBeNull();
  });
});

describe("buildBulkCreatePayload", () => {
  test("bidPercentage tek ondalıklı string", () => {
    const p = buildBulkCreatePayload(["1", "2"], 4);
    expect(p.requests).toEqual([
      { bidPercentage: "4.0", listingId: "1" },
      { bidPercentage: "4.0", listingId: "2" },
    ]);
  });
  test("500'den fazla veya boş → hata", () => {
    expect(() => buildBulkCreatePayload(Array.from({ length: AD_BULK_CHUNK + 1 }, (_, i) => String(i)), 4)).toThrow();
    expect(() => buildBulkCreatePayload([], 4)).toThrow();
  });
  test("100.000 ilan 500'lük parçalara bölününce hiçbiri sınırı aşmaz", () => {
    const ids = Array.from({ length: 100_000 }, (_, i) => String(i));
    const parts = chunk(ids, AD_BULK_CHUNK);
    expect(parts).toHaveLength(200);
    expect(() => parts.forEach((p) => buildBulkCreatePayload(p, 4))).not.toThrow();
  });
});

describe("buildCreateCampaignPayload", () => {
  test("COST_PER_SALE + Lean Automation adı + pazar", () => {
    const p = buildCreateCampaignPayload("EBAY_US", 6, new Date("2026-12-12T10:00:00.000Z"));
    expect(p).toEqual({
      campaignName: AD_CAMPAIGN_NAME,
      startDate: "2026-12-12T10:00:00.000Z",
      fundingStrategy: { fundingModel: "COST_PER_SALE", bidPercentage: "6.0" },
      marketplaceId: "EBAY_US",
    });
  });
});

describe("parseBulkCreateResponse", () => {
  test("başarı / zaten var / hata ayrımı", () => {
    const out = parseBulkCreateResponse({
      responses: [
        { listingId: "1", statusCode: 201, adId: "A1" },
        { listingId: "2", statusCode: 400, errors: [{ errorId: 35036, message: "An ad for listing ID 2 already exists." }] },
        { listingId: "3", statusCode: 400, errors: [{ errorId: 35048, message: "The listing ID 3 is invalid or has ended." }] },
        { listingId: "4", statusCode: 400, errors: [{ errorId: 35048, message: "The listing ID 4 is invalid or has ended." }] },
      ],
    });
    expect(out.created).toBe(1);
    expect(out.alreadyExists).toBe(1);
    expect(out.failed).toBe(2);
    expect(out.errors["35048"].count).toBe(2);
  });
  test("boş gövde → sıfırlar", () => {
    expect(parseBulkCreateResponse(undefined)).toEqual({ created: 0, alreadyExists: 0, failed: 0, errors: {} });
  });
  test("mergeOutcomes toplar", () => {
    const a = parseBulkCreateResponse({ responses: [{ listingId: "1", statusCode: 400, errors: [{ errorId: 1, message: "x" }] }] });
    const b = parseBulkCreateResponse({ responses: [{ listingId: "2", statusCode: 400, errors: [{ errorId: 1, message: "y" }] }, { listingId: "3", statusCode: 200 }] });
    const m = mergeOutcomes(a, b);
    expect(m.failed).toBe(2);
    expect(m.created).toBe(1);
    expect(m.errors["1"].count).toBe(2);
    expect(m.errors["1"].message).toBe("x");
  });
  test("summarizeAdErrors: boşsa null, doluysa kısa metin", () => {
    expect(summarizeAdErrors({})).toBeNull();
    expect(summarizeAdErrors({ "35048": { count: 3, message: "ended" } })).toBe("35048 ×3: ended");
  });
});

describe("kampanya bulma", () => {
  test("ada göre bulur, ENDED olanı atlar", () => {
    const json = {
      campaigns: [
        { campaignId: "1", campaignName: "Lean Automation", campaignStatus: "ENDED" },
        { campaignId: 2, campaignName: "Lean Automation", campaignStatus: "RUNNING" },
      ],
    };
    expect(findCampaignByName(json, "Lean Automation")).toEqual({ campaignId: "2", status: "RUNNING" });
    expect(findCampaignByName({ campaigns: [] }, "Lean Automation")).toBeNull();
    expect(findCampaignByName({}, "Lean Automation")).toBeNull();
  });
  test("Location başlığından kimlik", () => {
    expect(campaignIdFromLocation("https://api.ebay.com/sell/marketing/v1/ad_campaign/1234567890")).toBe("1234567890");
    expect(campaignIdFromLocation(null)).toBeNull();
    expect(campaignIdFromLocation("https://x/y")).toBeNull();
  });
  test("parseAdsTotal", () => {
    expect(parseAdsTotal({ total: 42, ads: [] })).toBe(42);
    expect(parseAdsTotal({})).toBeNull();
  });
});

describe("adsSkipReason", () => {
  test("kapalı / izin eksik / pasif mağaza atlanır", () => {
    expect(adsSkipReason({ adsEnabled: false, oauthScopeVersion: 2, isActive: true })).toBe("disabled");
    expect(adsSkipReason({ adsEnabled: true, oauthScopeVersion: 1, isActive: true })).toBe("reauth");
    expect(adsSkipReason({ adsEnabled: true, oauthScopeVersion: 2, isActive: false })).toBe("inactive");
    expect(adsSkipReason({ adsEnabled: true, oauthScopeVersion: 2, isActive: true })).toBeNull();
  });
});

describe("selectSyncWindow", () => {
  const wed = new Date("2026-12-09T03:00:00.000Z"); // Çarşamba
  const sun = new Date("2026-12-13T03:00:00.000Z"); // Pazar
  test("ilk çalışma → tam", () => expect(selectSyncWindow(null, wed)).toEqual({ mode: "full", since: null }));
  test("Pazar → tam", () => expect(selectSyncWindow(new Date("2026-12-12T00:00:00Z"), sun).mode).toBe("full"));
  test("hafta içi → son çalışmadan 3 gün öncesi", () => {
    const w = selectSyncWindow(new Date("2026-12-08T03:00:00.000Z"), wed);
    expect(w.mode).toBe("incremental");
    expect(w.since?.toISOString()).toBe("2026-12-05T03:00:00.000Z");
  });
});
