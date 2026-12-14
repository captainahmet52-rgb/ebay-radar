import { describe, test, expect } from "vitest";
import { isListingEligibleForPoll, isStoreOperational } from "@/lib/ebay/listing-eligibility";

const open = { isActive: true, needsReauth: false };

describe("isStoreOperational", () => {
  test("aktif ve bağlantısı sağlam mağaza → true", () => {
    expect(isStoreOperational(open)).toBe(true);
  });
  test("needsReauth alanı yoksa (undefined) aktif mağaza → true", () => {
    expect(isStoreOperational({ isActive: true })).toBe(true);
  });
  test("kapalı mağaza → false", () => {
    expect(isStoreOperational({ isActive: false, needsReauth: false })).toBe(false);
  });
  test("bağlantısı kopuk mağaza → false", () => {
    expect(isStoreOperational({ isActive: true, needsReauth: true })).toBe(false);
  });
  test("mağaza yoksa → false", () => {
    expect(isStoreOperational(null)).toBe(false);
    expect(isStoreOperational(undefined)).toBe(false);
  });
});

describe("isListingEligibleForPoll", () => {
  test("aktif mağazada active ilan → uygun", () => {
    expect(isListingEligibleForPoll({ status: "active", lastEbayError: null, ebayAccount: open })).toBe(true);
  });

  test("dondurulmuş mağazada active ilan → uygun DEĞİL (yayın/fiyat/stok durur)", () => {
    expect(
      isListingEligibleForPoll({
        status: "active",
        lastEbayError: null,
        ebayAccount: { isActive: false, needsReauth: false },
      })
    ).toBe(false);
  });

  test("bağlantısı kopuk mağazada active ilan → uygun DEĞİL", () => {
    expect(
      isListingEligibleForPoll({
        status: "active",
        lastEbayError: null,
        ebayAccount: { isActive: true, needsReauth: true },
      })
    ).toBe(false);
  });

  test("paused + hata yok + aktif mağaza → uygun (stok geri gelince açılır)", () => {
    expect(isListingEligibleForPoll({ status: "paused", lastEbayError: null, ebayAccount: open })).toBe(true);
  });

  test("paused + eBay hatası var + aktif mağaza → uygun DEĞİL", () => {
    expect(
      isListingEligibleForPoll({ status: "paused", lastEbayError: "token hatası", ebayAccount: open })
    ).toBe(false);
  });

  test("paused + hata yok ama mağaza kapalı → uygun DEĞİL", () => {
    expect(
      isListingEligibleForPoll({
        status: "paused",
        lastEbayError: null,
        ebayAccount: { isActive: false, needsReauth: false },
      })
    ).toBe(false);
  });

  test("ebayAccount ilişkisi yoksa → uygun DEĞİL", () => {
    expect(isListingEligibleForPoll({ status: "active", lastEbayError: null, ebayAccount: null })).toBe(false);
  });

  test("ended / draft ilan → uygun DEĞİL", () => {
    expect(isListingEligibleForPoll({ status: "ended", lastEbayError: null, ebayAccount: open })).toBe(false);
    expect(isListingEligibleForPoll({ status: "draft", lastEbayError: null, ebayAccount: open })).toBe(false);
  });
});

describe("OPERATIONAL_STORE_WHERE", () => {
  test("isStoreOperational ile aynı kuralı Prisma filtresi olarak ifade eder", async () => {
    const { OPERATIONAL_STORE_WHERE } = await import("@/lib/ebay/listing-eligibility");
    expect(OPERATIONAL_STORE_WHERE).toEqual({ isActive: true, needsReauth: false });
  });
});
