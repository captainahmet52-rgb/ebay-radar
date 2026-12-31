import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accountFindFirst: vi.fn(),
  productFindUnique: vi.fn(),
  listingFindFirst: vi.fn(),
  listingCount: vi.fn(),
  listingCreate: vi.fn(),
  listingUpdate: vi.fn(),
  listingUpdateMany: vi.fn(),
  productUpdate: vi.fn(),
  productUpsert: vi.fn(),
  userFindUnique: vi.fn(),
  readLiveAmazonProduct: vi.fn(),
  createOrUpdateListing: vi.fn(),
  resumeListing: vi.fn(),
  calculateEbayPriceForMarket: vi.fn(),
}));

vi.mock("@/lib/api-helpers", () => ({
  requireAuth: (handler: (req: unknown, ctx: unknown) => unknown) => (req: unknown, ctx: unknown) => handler(req, ctx),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    ebayAccount: { findFirst: (...args: unknown[]) => mocks.accountFindFirst(...args) },
    listing: {
      findFirst: (...args: unknown[]) => mocks.listingFindFirst(...args),
      count: (...args: unknown[]) => mocks.listingCount(...args),
      create: (...args: unknown[]) => mocks.listingCreate(...args),
      update: (...args: unknown[]) => mocks.listingUpdate(...args),
      updateMany: (...args: unknown[]) => mocks.listingUpdateMany(...args),
    },
    product: {
      findUnique: (...args: unknown[]) => mocks.productFindUnique(...args),
      update: (...args: unknown[]) => mocks.productUpdate(...args),
      upsert: (...args: unknown[]) => mocks.productUpsert(...args),
    },
    user: { findUnique: (...args: unknown[]) => mocks.userFindUnique(...args) },
  },
}));

vi.mock("@/lib/scanner/live-product", () => ({
  AMAZON_PENDING_MESSAGE: "Bekliyor",
  AmazonDataPendingError: class AmazonDataPendingError extends Error {},
  readLiveAmazonProduct: (...args: unknown[]) => mocks.readLiveAmazonProduct(...args),
}));

vi.mock("@/lib/ebay-listings", () => ({
  createOrUpdateListing: (...args: unknown[]) => mocks.createOrUpdateListing(...args),
}));
vi.mock("@/lib/ebay/inventory", () => ({ resumeListing: (...args: unknown[]) => mocks.resumeListing(...args) }));

vi.mock("@/lib/repricer", async (importActual) => ({
  ...await importActual<typeof import("@/lib/repricer")>(),
  calculateEbayPriceForMarket: (...args: unknown[]) => mocks.calculateEbayPriceForMarket(...args),
}));

import { POST as createListing } from "@/app/api/listings/route";
import { PUT as resumeListingRoute } from "@/app/api/listings/[id]/resume/route";
import { POST as addProduct } from "@/app/api/products/route";
import { POST as scrapeProduct } from "@/app/api/products/[id]/scrape/route";

const product = {
  id: "p1", asin: "B08N5WRWNW", amazonPrice: 20, amazonMarket: "US",
  amazonStockStatus: "in_stock", amazonStockQty: 5, ebayFeeRate: 0.136,
  targetMargin: 0.2, pollTier: "normal",
};
const settings = {
  uploadProfitMarginPct: 30, uploadMarginTiers: null, uploadMinProfitAmount: 4,
  ebayIntlFeePct: 0, ebayFxFeePct: 0, crossExtraPct: 0, crossExtraFixed: 0,
};
const repricerResult = { ebayPrice: 50, netProfit: 5, marginPct: 0.1 };
const req = (url: string, method: string, body?: unknown) => new Request(url, {
  method,
  ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.accountFindFirst.mockResolvedValue({ id: "a1", marketplace: "EBAY_US", isActive: true, productLimit: 10 });
  mocks.productFindUnique.mockResolvedValue(product);
  mocks.listingFindFirst.mockResolvedValue(null);
  mocks.listingCount.mockResolvedValue(0);
  mocks.listingCreate.mockResolvedValue({ id: "l1" });
  mocks.listingUpdate.mockResolvedValue({ id: "l1", status: "active" });
  mocks.listingUpdateMany.mockResolvedValue({ count: 1 });
  mocks.productUpdate.mockResolvedValue(product);
  mocks.productUpsert.mockResolvedValue(product);
  mocks.userFindUnique.mockResolvedValue({ ...settings, productLimit: 10, uploadSourceMarket: "US", uploadEbaySite: "EBAY_US", _count: { productDistributions: 0 } });
  mocks.readLiveAmazonProduct.mockResolvedValue({ price: 20, stockStatus: "in_stock", stockQty: 5, title: "Ürün" });
  mocks.createOrUpdateListing.mockResolvedValue({ listingId: "e1", offerId: "o1", sku: "s1" });
  mocks.calculateEbayPriceForMarket.mockResolvedValue(repricerResult);
});

describe("marjı oran olarak repricer'a ileten route'lar", () => {
  it("listings POST yüzde ayarını orana çevirir ve minimum kârı iletir", async () => {
    const response = await createListing(req("http://local/api/listings", "POST", { productId: "p1", ebayAccountId: "a1" }) as never, { userId: "u1" } as never);
    expect(response.status).toBe(201);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][4]).toBe(0.3);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][6]).toBe(4);
  });

  it("resume PUT listing marjını veya ayar yedeğini orana çevirir", async () => {
    const listing = {
      id: "l1", userId: "u1", productId: "p1", status: "paused", marginPct: 25,
      ebayAccountId: "a1", ebaySite: "EBAY_US", ebaySku: "s1", ebayOfferId: "o1",
      ebayAccount: { isActive: true }, product,
      user: { ...settings },
    };
    mocks.listingFindFirst.mockResolvedValue(listing);
    const context = { userId: "u1", params: Promise.resolve({ id: "l1" }) };

    const first = await resumeListingRoute(req("http://local/api/listings/l1/resume", "PUT") as never, context as never);
    expect(first.status).toBe(200);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][4]).toBe(0.25);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][6]).toBe(4);

    mocks.listingFindFirst.mockResolvedValue({ ...listing, marginPct: null });
    const second = await resumeListingRoute(req("http://local/api/listings/l1/resume", "PUT") as never, context as never);
    expect(second.status).toBe(200);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[1][4]).toBe(0.3);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[1][6]).toBe(4);
  });

  it("products POST yüzde ayarını orana çevirir ve minimum kârı iletir", async () => {
    const response = await addProduct(req("http://local/api/products", "POST", { asin: product.asin }) as never, { userId: "u1" } as never);
    expect(response.status).toBe(201);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][4]).toBe(0.3);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][6]).toBe(4);
  });

  it("products scrape POST listing marjını orana çevirir ve minimum kârı iletir", async () => {
    mocks.listingFindFirst.mockResolvedValue({ marginPct: 25, ebaySite: "EBAY_US", status: "active" });
    const response = await scrapeProduct(req("http://local/api/products/p1/scrape", "POST") as never, {
      userId: "u1", params: Promise.resolve({ id: "p1" }),
    } as never);
    expect(response.status).toBe(200);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][4]).toBe(0.25);
    expect(mocks.calculateEbayPriceForMarket.mock.calls[0][6]).toBe(4);
    expect(mocks.listingUpdateMany).toHaveBeenCalledWith({
      where: { userId: "u1", productId: "p1", status: "active", ebaySite: "EBAY_US" },
      data: { currentPrice: repricerResult.ebayPrice, currentQty: 1 },
    });
  });
});
