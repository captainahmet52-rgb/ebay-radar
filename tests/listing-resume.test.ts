import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ listing: { findFirst: vi.fn(), update: vi.fn() }, product: { update: vi.fn() } }));
const ebay = vi.hoisted(() => ({ revise: vi.fn(), resume: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/api-helpers", () => ({ requireAuth: (h: unknown) => h }));
vi.mock("@/lib/scanner/live-product", () => ({
  AMAZON_PENDING_MESSAGE: "",
  AmazonDataPendingError: class extends Error {},
  readLiveAmazonProduct: async () => ({ price: 10, stockStatus: "in_stock", stockQty: null }),
}));
vi.mock("@/lib/repricer", () => ({ determineQty: () => 2, calculateEbayPriceForMarket: async () => ({ ebayPrice: 19.99 }) }));
vi.mock("@/lib/cross-market", () => ({ AD_FEE_SELECT: {}, resolveExtraCosts: () => ({}), withAdFee: (extras: object) => extras }));
vi.mock("@/lib/margin-tiers", () => ({ resolveMarginRate: () => 0.2 }));
vi.mock("@/lib/ebay/inventory", () => ({ resumeListing: ebay.resume }));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: async () => "t" }));
vi.mock("@/lib/ebay/trading", () => ({ reviseInventoryStatus: ebay.revise }));

import { PUT } from "@/app/api/listings/[id]/resume/route";

const listing = { id: "l1", status: "paused", isLegacy: true, ebayListingId: "111", ebayAccountId: "a1", ebayAccount: { isActive: true, marketplace: "EBAY_US" }, product: { asin: "B000000001" } };
const resume = () =>
  (PUT as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request("http://x", { method: "PUT" }), { userId: "u1", params: Promise.resolve({ id: "l1" }) });

beforeEach(() => {
  vi.resetAllMocks();
  db.listing.findFirst.mockResolvedValue(listing);
  db.listing.update.mockResolvedValue({});
  db.product.update.mockResolvedValue({});
  ebay.revise.mockResolvedValue({ ok: true, ack: "Success", errors: [] });
});

describe("yeniden açma", () => {
  it("legacy ilan Trading ile fiyat + adet gönderir", async () => {
    expect((await resume()).status).toBe(200);
    expect(ebay.revise).toHaveBeenCalledWith("t", "EBAY_US", "111", 19.99, 2);
    expect(ebay.resume).not.toHaveBeenCalled();
  });
  it("eBay reddederse 502, DB değişmez", async () => {
    ebay.revise.mockResolvedValue({ ok: false, ack: "Failure", errors: ["x"] });
    expect((await resume()).status).toBe(502);
    expect(db.listing.update).not.toHaveBeenCalled();
    expect(db.product.update).not.toHaveBeenCalled();
  });
  it("çift diye kapatılan açılamaz", async () => {
    db.listing.findFirst.mockResolvedValue({ ...listing, status: "ended", endedReason: "duplicate" });
    const res = await resume();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Bu ilan çift olduğu için kapatıldı");
    expect(ebay.revise).not.toHaveBeenCalled();
  });
});
