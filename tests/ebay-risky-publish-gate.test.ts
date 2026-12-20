import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  productFind: vi.fn(),
  details: vi.fn(),
  vero: vi.fn(),
  images: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { product: { findUnique: mocks.productFind } } }));
vi.mock("@/lib/amazon-details", () => ({ ensureAmazonDetails: mocks.details }));
vi.mock("@/lib/ebay/vero", () => ({ checkVero: mocks.vero }));
vi.mock("@/lib/ebay/listing-media", () => ({ advanceEbayImages: mocks.images }));
vi.mock("@/lib/ebay/taxonomy", () => ({ getAspectsForCategory: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/ebay/trading", () => ({ uploadSiteHostedPicture: vi.fn() }));
vi.mock("@/lib/sharkapi", () => ({ isSharkApiConfigured: () => true }));
vi.mock("@/lib/ebay/listing-copy", () => ({
  isEbayCopyConfigured: () => true,
  generateEbayCopy: vi.fn(),
  languageFor: () => "en",
}));

import { ContentHoldError, MediaPendingError, VeroBlockedError, prepareListingContent } from "@/lib/ebay/listing-content";

const opts = (title: string, categoryPath: string | null) => {
  mocks.productFind.mockResolvedValue({ title, asin: "B0TEST0001" });
  return {
    productId: "p1",
    marketplace: "EBAY_US",
    categoryId: "1",
    accessToken: "t",
    competitor: { itemId: null, title: null, categoryPath, aspects: {} },
    log: () => {},
  };
};

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.details.mockResolvedValue(null);
  mocks.vero.mockResolvedValue({ blocked: false });
  mocks.images.mockResolvedValue({ state: "pending" });
});

describe("prepareListingContent: riskli ürün kapısı", () => {
  it("gıda ürünü VeroBlockedError ile durur; görsel üretimi hiç başlamaz", async () => {
    const p = prepareListingContent(opts("Spicy Fermented Kimchi Pack of 8", "Other Baby > Baby"));
    await expect(p).rejects.toBeInstanceOf(VeroBlockedError);
    await expect(p).rejects.toThrow(/Gıda\/medikal risk/);
    expect(mocks.images).not.toHaveBeenCalled();
  });

  it("riskli kategori yolu da durdurur", async () => {
    await expect(prepareListingContent(opts("Mystery Item", "Food & Beverages > Snacks"))).rejects.toBeInstanceOf(
      VeroBlockedError
    );
    expect(mocks.images).not.toHaveBeenCalled();
  });

  it("masum ürün kapıdan geçer (görsel adımına ulaşır)", async () => {
    await expect(prepareListingContent(opts("Food Storage Containers with Lids", "Home & Garden > Kitchen"))).rejects.toBeInstanceOf(
      MediaPendingError
    );
    expect(mocks.images).toHaveBeenCalledTimes(1);
  });

  it("Amazon ayrıntıları eklentiden bekleniyorsa details_pending ile bekler; ücretli görsel üretimi başlamaz", async () => {
    mocks.details.mockResolvedValue("pending");
    const p = prepareListingContent(opts("Desk Fan", null));
    await expect(p).rejects.toBeInstanceOf(ContentHoldError);
    await expect(p).rejects.toMatchObject({ kind: "details_pending" });
    expect(mocks.images).not.toHaveBeenCalled();
    expect(mocks.vero).not.toHaveBeenCalled();
  });
});
