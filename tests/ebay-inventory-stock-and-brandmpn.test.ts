import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  listingFind: vi.fn(),
  listingUpdate: vi.fn(),
  prepare: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { listing: { findUnique: mocks.listingFind, update: mocks.listingUpdate } },
}));
vi.mock("@/lib/ebay/client", () => ({
  EbayClient: class {
    get = mocks.get;
    post = mocks.post;
    put = mocks.put;
  },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn().mockResolvedValue("tok") }));
vi.mock("@/lib/ebay/account", () => ({
  checkPoliciesValid: vi.fn().mockResolvedValue({ valid: true, missing: [], reauth: false }),
  getPolicyIds: vi.fn().mockResolvedValue({
    fulfillmentPolicyId: "f",
    paymentPolicyId: "p",
    returnPolicyId: "r",
    offerLocationKey: "loc",
  }),
}));
vi.mock("@/lib/ebay/taxonomy", () => ({
  suggestListingCategory: vi.fn().mockResolvedValue({ categoryId: "123", offerMarketplaceId: "EBAY_US" }),
  getRequiredAspects: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/ebay/competitor-hints", () => ({
  loadCompetitorHintsFor: vi.fn().mockResolvedValue(null),
  identifierFields: () => ({}),
}));
vi.mock("@/lib/ebay/listing-content", () => ({
  RetryLaterError: class extends Error {},
  VeroBlockedError: class extends Error {},
  prepareListingContent: mocks.prepare,
}));

import { endListing, pauseListing, publishListing } from "@/lib/ebay/inventory";

const BULK = "/sell/inventory/v1/bulk_update_price_quantity";
const itemWithQty = (quantity: number | undefined) => ({ availability: { shipToLocationAvailability: { quantity } } });

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.listingUpdate.mockResolvedValue({});
  vi.spyOn(console, "warn").mockImplementation(() => {}).mockClear();
});

describe("pauseListing / endListing: stok sıfırlama", () => {
  it("bulk_update başarılıysa doğrulama GET'i yapılmaz", async () => {
    mocks.post.mockResolvedValue({});
    await pauseListing("acc", "SKU-1");
    expect(mocks.post).toHaveBeenCalledWith(BULK, {
      requests: [{ sku: "SKU-1", shipToLocationAvailability: { quantity: 0 } }],
    });
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("bulk_update 400 verir ama stok gerçekten 0 → başarı sayılır (tek uyarı)", async () => {
    mocks.post.mockRejectedValue(new Error("HTTP 400"));
    mocks.get.mockResolvedValue(itemWithQty(0));
    await expect(pauseListing("acc", "SKU-1")).resolves.toBeUndefined();
    expect(mocks.get).toHaveBeenCalledWith("/sell/inventory/v1/inventory_item/SKU-1");
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("stok 0 değilse İLK hata fırlar", async () => {
    const original = new Error("HTTP 400");
    mocks.post.mockRejectedValue(original);
    mocks.get.mockResolvedValue(itemWithQty(5));
    await expect(pauseListing("acc", "SKU-1")).rejects.toBe(original);
  });

  it("miktar alanı yoksa da (undefined) başarı sayılmaz", async () => {
    const original = new Error("HTTP 400");
    mocks.post.mockRejectedValue(original);
    mocks.get.mockResolvedValue(itemWithQty(undefined));
    await expect(pauseListing("acc", "SKU-1")).rejects.toBe(original);
  });

  it("doğrulama GET'i de hata verirse İLK hata fırlar", async () => {
    const original = new Error("HTTP 400");
    mocks.post.mockRejectedValue(original);
    mocks.get.mockRejectedValue(new Error("GET 500"));
    await expect(pauseListing("acc", "SKU-1")).rejects.toBe(original);
  });

  it("endListing: stok adımı düşer ama offerId varsa withdraw denenir; başarılıysa çözülür (uyarı)", async () => {
    mocks.post.mockImplementation(async (path: string) => {
      if (path === BULK) throw new Error("HTTP 400");
      return {};
    });
    mocks.get.mockResolvedValue(itemWithQty(7));
    await expect(endListing("acc", "SKU-1", "OFF-1")).resolves.toBeUndefined();
    expect(mocks.post).toHaveBeenCalledWith("/sell/inventory/v1/offer/OFF-1/withdraw", {});
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("endListing: stok adımı düşer ve withdraw da düşerse stok hatası fırlar", async () => {
    const stockErr = new Error("stok 400");
    mocks.post.mockImplementation(async (path: string) => {
      throw path === BULK ? stockErr : new Error("withdraw 500");
    });
    mocks.get.mockResolvedValue(itemWithQty(7));
    await expect(endListing("acc", "SKU-1", "OFF-1")).rejects.toBe(stockErr);
  });

  it("endListing: stok adımı düşer ve offerId yoksa fırlar (withdraw denenmez)", async () => {
    const stockErr = new Error("stok 400");
    mocks.post.mockRejectedValue(stockErr);
    mocks.get.mockResolvedValue(itemWithQty(7));
    await expect(endListing("acc", "SKU-1", null)).rejects.toBe(stockErr);
    expect(mocks.post).toHaveBeenCalledTimes(1);
  });

  it("endListing: stok doğrulanırsa (400 ama qty 0) withdraw yine çalışır", async () => {
    mocks.post.mockImplementation(async (path: string) => {
      if (path === BULK) throw new Error("HTTP 400");
      return {};
    });
    mocks.get.mockResolvedValue(itemWithQty(0));
    await endListing("acc", "SKU-1", "OFF-1");
    expect(mocks.post).toHaveBeenLastCalledWith("/sell/inventory/v1/offer/OFF-1/withdraw", {});
  });

  it("endListing: stok sıfırlanır, withdraw hatası (stok sağlam) olduğu gibi fırlar", async () => {
    const withdrawErr = new Error("withdraw 500");
    mocks.post.mockImplementation(async (path: string) => {
      if (path === BULK) return {};
      throw withdrawErr;
    });
    await expect(endListing("acc", "SKU-1", "OFF-1")).rejects.toBe(withdrawErr);
  });
});

describe("publishListing: BrandMPN (25002) kurtarma", () => {
  const listing = (publishStage: string | null) => ({
    id: "l1",
    ebayAccountId: "acc",
    ebayAccount: { needsReauth: false, marketplace: "EBAY_US" },
    product: { id: "p1", asin: "B0TEST0001", title: "Test" },
    ebaySku: "EBAY-B0TEST0001",
    ebayOfferId: "OFF-1",
    ebayListingId: null,
    currentQty: 3,
    currentPrice: 19.9,
    publishStage,
  });

  it("offer_created'ta BrandMPN hatası → aşama pending_publish'e döner, offerId korunur", async () => {
    mocks.listingFind.mockResolvedValue(listing("offer_created"));
    const err = new Error("Input data for tag <BrandMPN> is invalid or missing");
    mocks.post.mockRejectedValue(err);
    await expect(publishListing("acc", "l1")).rejects.toBe(err);
    const data = mocks.listingUpdate.mock.calls.at(-1)?.[0].data;
    expect(data.publishStage).toBe("pending_publish");
    expect(data.lastEbayError).toContain("BrandMPN");
    expect(data).not.toHaveProperty("ebayOfferId");
  });

  it("başka publish hatasında aşama değişmez (eski davranış)", async () => {
    mocks.listingFind.mockResolvedValue(listing("offer_created"));
    mocks.post.mockRejectedValue(new Error("HTTP 500"));
    await expect(publishListing("acc", "l1")).rejects.toThrow("HTTP 500");
    const data = mocks.listingUpdate.mock.calls.at(-1)?.[0].data;
    expect(data).toEqual({ lastEbayError: "publish aşaması: HTTP 500" });
  });

  it("pending_publish + mevcut offer → inventory_item yeniden yazılır, yeni offer açılmaz, mevcut offer publish edilir", async () => {
    mocks.listingFind.mockResolvedValue(listing("pending_publish"));
    mocks.prepare.mockResolvedValue({ title: "T", description: "D", aspects: {}, imageUrls: ["u"], brand: null, mpn: null, upc: null });
    mocks.put.mockResolvedValue({});
    mocks.post.mockResolvedValue({ listingId: "110011" });
    const res = await publishListing("acc", "l1");
    expect(mocks.put).toHaveBeenCalledTimes(1);
    expect(mocks.post).toHaveBeenCalledTimes(1);
    expect(mocks.post.mock.calls[0][0]).toBe("/sell/inventory/v1/offer/OFF-1/publish");
    expect(res).toEqual({ listingId: "110011", offerId: "OFF-1", sku: "EBAY-B0TEST0001" });
  });
});
