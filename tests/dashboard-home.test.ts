import { describe, expect, it, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  order: { findMany: vi.fn(), groupBy: vi.fn() },
  ebayAccount: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  listing: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { loadDashboardHome, mapHomeProduct } from "@/lib/dashboard-home";
import { computeSaleProfit } from "@/lib/repricer";

type Row = Parameters<typeof mapHomeProduct>[0];
const row = (over: Partial<Row> = {}, image: string[] = ["x"]): Row => ({
  id: "l1", currentPrice: 30, ebaySite: "EBAY_US", views30d: 2, ebayAccount: { adsEnabled: false, adRatePct: 5, adCampaignId: null },
  product: { title: "Ürün", ebayImageUrls: image, imageUrl: null, amazonPrice: 10, amazonMarket: "US", ebayFeeRate: 0.13, calculatedEbayPrice: null },
  ...over,
});

describe("dashboard home", () => {
  beforeEach(() => {
    db.order.findMany.mockResolvedValue([]);
    db.order.groupBy.mockResolvedValue([]);
    db.listing.findMany.mockResolvedValue([]);
    db.listing.count.mockResolvedValue(4);
    db.user.findUnique.mockResolvedValue({ uploadDailyLimit: 20 });
  });

  it("görselsiz ilanı dahil etmez", () => {
    expect(mapHomeProduct(row({}, []), 0, 10, 0)).toBeNull();
  });

  it("kârdan eBay ücretini düşer", () => {
    const p = mapHomeProduct(row(), 0, 10, 0.02);
    expect(p?.profit).toBe(computeSaleProfit(30, 10, 0.13, "EBAY_US", 0.02).netProfit);
    expect(p?.profit).toBeLessThan(20);
  });

  it("fiyat ya da maliyet eksikken kâr null olur", () => {
    expect(mapHomeProduct(row({ currentPrice: null }), 0, 10, 0)?.profit).toBeNull();
    expect(mapHomeProduct(row(), 0, null, 0)?.profit).toBeNull();
  });

  it("bugünkü yüklemeyi UTC gününden sayar, ortak havuz limitini bir kez ekler", async () => {
    const acc = { marketplace: "EBAY_US", needsReauth: false, recommendedDailyUpload: null, shieldMode: null };
    db.ebayAccount.findMany.mockResolvedValue([
      { ...acc, id: "a", dailyUploadLimit: 5 },
      { ...acc, id: "b", dailyUploadLimit: null },
      { ...acc, id: "c", dailyUploadLimit: null },
    ]);
    const res = await loadDashboardHome("u", new Date("2026-12-28T01:30:00Z"));
    expect(res.uploads).toEqual({ done: 4, limit: 25 });
    expect(db.listing.count.mock.calls[0][0].where.createdAt.gte.toISOString()).toBe("2026-12-28T00:00:00.000Z");
  });

  it("mağaza yoksa limit null olur", async () => {
    db.ebayAccount.findMany.mockResolvedValue([]);
    expect((await loadDashboardHome("u")).uploads).toEqual({ done: 0, limit: null });
  });
});
