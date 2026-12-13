import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  del: vi.fn(),
  endListing: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { listing: { delete: mocks.del } } }));
vi.mock("@/lib/ebay/inventory", () => ({ endListing: mocks.endListing }));

import { endAndDeleteListing, type EndableListing } from "@/lib/listings/end-and-delete";

const base: EndableListing = {
  id: "l1",
  ebayListingId: "110001",
  ebaySku: "SKU-1",
  ebayOfferId: "off1",
  ebayAccountId: "acc1",
  product: { asin: "B000TEST" },
};

describe("endAndDeleteListing", () => {
  beforeEach(() => {
    mocks.del.mockReset().mockResolvedValue({});
    mocks.endListing.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("eBay'de sonlandırır ve sonra DB satırını siler", async () => {
    const r = await endAndDeleteListing(base);
    expect(r).toEqual({ ok: true, endedOnEbay: true });
    expect(mocks.endListing).toHaveBeenCalledWith("acc1", "SKU-1", "off1");
    expect(mocks.del).toHaveBeenCalledWith({ where: { id: "l1" } });
  });

  it("ebaySku yoksa EBAY-<asin> kullanır", async () => {
    await endAndDeleteListing({ ...base, ebaySku: null });
    expect(mocks.endListing).toHaveBeenCalledWith("acc1", "EBAY-B000TEST", "off1");
  });

  it("endListing hata verirse DB satırını SİLMEZ ve hatayı döner", async () => {
    mocks.endListing.mockRejectedValue(new Error("eBay 500"));
    const r = await endAndDeleteListing(base);
    expect(r).toEqual({ ok: false, error: "eBay 500" });
    expect(mocks.del).not.toHaveBeenCalled();
  });

  it("hata mesajını 200 karaktere kırpar", async () => {
    mocks.endListing.mockRejectedValue(new Error("x".repeat(500)));
    const r = await endAndDeleteListing(base);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toHaveLength(200);
  });

  it("ebayListingId yoksa endListing çağırmadan siler", async () => {
    const r = await endAndDeleteListing({ ...base, ebayListingId: null });
    expect(r).toEqual({ ok: true, endedOnEbay: false });
    expect(mocks.endListing).not.toHaveBeenCalled();
    expect(mocks.del).toHaveBeenCalledWith({ where: { id: "l1" } });
  });
});
