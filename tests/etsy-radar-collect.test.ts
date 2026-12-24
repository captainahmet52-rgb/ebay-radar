import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { auth, db } = vi.hoisted(() => ({ auth: vi.fn(), db: {
  extensionToken: { findUnique: vi.fn(), update: vi.fn() }, user: { findUnique: vi.fn() },
  etsyRadarShop: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), createMany: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  etsyRadarListing: { count: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn(), findMany: vi.fn(), createMany: vi.fn(), update: vi.fn() },
  etsyRadarShopCategory: { createMany: vi.fn() }, etsyRadarShopDay: { findMany: vi.fn(), upsert: vi.fn() }, etsyRadarMatch: { findMany: vi.fn() }, etsyRadarReview: { findMany: vi.fn(), updateMany: vi.fn(), create: vi.fn() }, $transaction: vi.fn(),
} }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { GET, POST } from "@/app/api/etsy/radar/collect/route";
import { CHINA_CATALOG, CHINA_CATEGORY_NAMES, isChinaCategory } from "@/lib/etsy/china-catalog";
import { yearSalesOf } from "@/lib/etsy/radar-query";
const req = (method: "GET" | "POST", body?: unknown) => new NextRequest("http://localhost/api/etsy/radar/collect", { method, headers: { authorization: "Bearer lean_ext_abcdefghijklmnopqrstuvwxyz" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
beforeEach(() => { vi.resetAllMocks(); db.extensionToken.findUnique.mockResolvedValue({ id: "t", userId: "u", revokedAt: null }); db.user.findUnique.mockResolvedValue({ role: "admin" }); db.extensionToken.update.mockResolvedValue({}); db.etsyRadarShop.findMany.mockResolvedValue([]); db.etsyRadarListing.findMany.mockResolvedValue([]); db.etsyRadarMatch.findMany.mockResolvedValue([]); db.$transaction.mockResolvedValue([]); });
const listing = (listingId: string, extra = {}) => ({ listingId, title: "Item", price: 10, currency: "USD", imageUrl: null, shopName: `Shop${listingId}`, rating: null, reviewCount: 1, bestseller: false, popular: false, isAd: false, ...extra });
const search = (listings: unknown[]) => POST(req("POST", { type: "search", category: "Crochet", subCategory: "Amigurumi", listings }));
describe("Etsy radar collect", () => {
  it("dedupes listings, keeps the first category and never wipes known values", async () => {
    db.etsyRadarListing.findMany.mockResolvedValue([{ listingId: "10001", category: "3D", subCategory: "Kalemlik", price: 5, imageUrl: "https://i.etsystatic.com/a.jpg", rating: 4.8, reviewCount: 90, searchCount: 2 }]);
    const response = await search([listing("10001", { reviewCount: null }), listing("10001", { reviewCount: null }), listing("10002"), listing("10003", { bestseller: true })]);
    expect(await response.json()).toEqual({ ok: true, saved: 3 });
    expect(db.etsyRadarListing.update).toHaveBeenCalledTimes(1);
    expect(db.etsyRadarListing.update.mock.calls[0][0].data).toMatchObject({ category: "3D", subCategory: "Kalemlik", searchCount: 3, reviewCount: 90, rating: 4.8, imageUrl: "https://i.etsystatic.com/a.jpg" });
    expect(db.etsyRadarListing.createMany.mock.calls[0][0].data).toHaveLength(2);
    expect(db.etsyRadarShop.createMany).toHaveBeenCalledWith({ data: [{ shopName: "Shop10003" }], skipDuplicates: true });
    expect(db.etsyRadarShopCategory.createMany).toHaveBeenCalledWith({ data: [{ shopName: "Shop10003", category: "Crochet" }], skipDuplicates: true });
  });
  it("saves a shop with measured daily and yearly sales, keeping the known opening year", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T10:00:00Z") });
    db.etsyRadarShop.findUnique.mockResolvedValue({ openedYear: 2020, rating: 4.9, reviewCount: 5, location: "US" });
    db.etsyRadarShopDay.findMany.mockResolvedValue([{ day: "2026-12-21", totalSales: 1000 }, { day: "2026-12-23", totalSales: 1004 }]);
    const response = await POST(req("POST", { type: "shop", shopName: "ShopOne", totalSales: 1004, rating: null, reviewCount: null, location: null, openedYear: null }));
    vi.useRealTimers();
    expect(response.status).toBe(200);
    const saved = db.etsyRadarShop.upsert.mock.calls[0][0];
    expect(saved.update).toMatchObject({ dailySales: 2, yearSales: 730, openedYear: 2020, rating: 4.9, location: "US" });
    expect(saved.create).not.toHaveProperty("type");
  });
  it("only marks a missing shop as checked", async () => {
    db.etsyRadarShop.updateMany.mockResolvedValue({ count: 1 });
    expect((await POST(req("POST", { type: "shop", shopName: "ShopOne", missing: true }))).status).toBe(200);
    expect(Object.keys(db.etsyRadarShop.updateMany.mock.calls[0][0].data)).toEqual(["checkedAt"]);
    expect(db.etsyRadarShop.upsert).not.toHaveBeenCalled();
  });
  it("rejects invalid extension credentials and malformed bodies", async () => { db.extensionToken.findUnique.mockResolvedValue(null); expect((await GET(req("GET"))).status).toBe(401); db.extensionToken.findUnique.mockResolvedValue({ id: "t", userId: "u", revokedAt: null }); expect((await POST(req("POST", { type: "bad" }))).status).toBe(400); });
  it("calculates annual sales estimates", () => { const now = new Date("2026-12-23"); expect(yearSalesOf({ totalSales: null, openedYear: null, dailySales: null }, now)).toBeNull(); expect(yearSalesOf({ totalSales: 20, openedYear: 2026, dailySales: null }, now)).toBe(20); expect(yearSalesOf({ totalSales: 100, openedYear: 2020, dailySales: 1 }, now)).toBe(100); expect(yearSalesOf({ totalSales: 700, openedYear: 2020, dailySales: null }, now)).toBe(100); expect(yearSalesOf({ totalSales: 700, openedYear: null, dailySales: null }, now)).toBeNull(); });
  it("applies only200 in the shop query", async () => { const { loadRadar, radarQuerySchema } = await import("@/lib/etsy/radar-query"); db.etsyRadarListing.count.mockResolvedValue(0); db.etsyRadarListing.groupBy.mockResolvedValue([]); db.etsyRadarListing.aggregate.mockResolvedValue({ _max: { lastSeenAt: null } }); db.etsyRadarShop.count.mockResolvedValue(0); await loadRadar(radarQuerySchema.parse({ tab: "shops", only200: "1" })); expect(db.etsyRadarShop.count).toHaveBeenCalledWith({ where: { categories: { some: { category: { notIn: CHINA_CATEGORY_NAMES } } }, yearSales: { gte: 200 } } }); });
  it.each([
    ["", ["aliexpress"]],
    ["?sources=", ["aliexpress"]],
    ["?sources=temu", ["aliexpress"]],
    ["?sources=aliexpress,1688", ["aliexpress", "1688"]],
    ["?sources=1688", ["1688"]],
  ])("planda kaynak süzgeci %s", async (query, sources) => {
    const request = new NextRequest(`http://localhost/api/etsy/radar/collect${query}`, { headers: { authorization: "Bearer lean_ext_abcdefghijklmnopqrstuvwxyz" } });
    expect((await GET(request)).status).toBe(200);
    expect(db.etsyRadarMatch.findMany.mock.calls[0][0].where.source).toEqual({ in: sources });
  });
  it("yorum sırasını yalnız reviews=1 ile verir", async () => {
    expect(await (await GET(req("GET"))).json()).not.toHaveProperty("reviews");
    expect(db.etsyRadarReview.findMany).not.toHaveBeenCalled();
    db.etsyRadarReview.findMany.mockResolvedValue([{ productId: "1000001" }]);
    const request = new NextRequest("http://localhost/api/etsy/radar/collect?reviews=1", { headers: { authorization: "Bearer lean_ext_abcdefghijklmnopqrstuvwxyz" } });
    expect((await (await GET(request)).json()).reviews).toEqual([{ productId: "1000001" }]);
    expect(db.etsyRadarReview.findMany.mock.calls[0][0]).toMatchObject({ where: { source: "aliexpress", status: "pending" }, orderBy: { requestedAt: "asc" }, take: 5 });
  });
  it("yorum sonucunu yalnız var olan satıra yazar; başarısızlıkta eski değerler kalır", async () => {
    db.etsyRadarReview.updateMany.mockResolvedValue({ count: 1 });
    const done = await POST(req("POST", { type: "review", productId: "1000001", rating: 4.5, reviewCount: 0, photoReviewCount: null }));
    expect(await done.json()).toEqual({ ok: true, saved: 1 });
    await POST(req("POST", { type: "review", productId: "1000001", failed: true }));
    const [saved, failed] = db.etsyRadarReview.updateMany.mock.calls.map((call) => call[0]);
    expect(saved).toEqual({ where: { source: "aliexpress", productId: "1000001" }, data: { status: "done", rating: 4.5, reviewCount: 0, photoReviewCount: null, finishedAt: expect.any(Date) } });
    expect(failed.data).toEqual({ status: "failed", finishedAt: expect.any(Date) });
    expect(db.etsyRadarReview.create).not.toHaveBeenCalled();
    for (const bad of [{ rating: 6, reviewCount: 1, photoReviewCount: 1 }, { rating: 4 }]) {
      expect((await POST(req("POST", { type: "review", productId: "1000001", ...bad }))).status).toBe(400);
    }
  });
  it("plan Çin aramalarını içerir", async () => { const plan = await (await GET(req("GET"))).json(); expect(plan.searches).toContainEqual({ category: "Takı", subCategory: "Kolye", query: "dainty necklace" }); });
  it("her bizim aramadan sonra bir Çin araması gelir; eklenti nereden başlarsa başlasın hepsi bir turda biter", async () => {
    const { searches } = await (await GET(req("GET"))).json() as { searches: { category: string; subCategory: string; query: string }[] };
    const total = CHINA_CATALOG.flatMap((entry) => entry.searches).length;
    expect(searches.every((item, i) => isChinaCategory(item.category) === (i % 2 === 1))).toBe(true);
    const own = searches.filter((_, i) => i % 2 === 0).map((item) => `${item.category}/${item.subCategory}`);
    expect(new Set(own).size).toBe(own.length);
    for (let start = 0; start + 2 * total <= searches.length; start++) {
      const queries = searches.slice(start, start + 2 * total).filter((item) => isChinaCategory(item.category)).map((item) => item.query);
      expect(new Set(queries).size).toBe(total);
    }
  });
  it.each([
    ["Takı", "Kolye", "Crochet", "Amigurumi", "Crochet", "Amigurumi"],
    ["Crochet", "Amigurumi", "Takı", "Kolye", "Crochet", "Amigurumi"],
  ])("%s ürünü %s iken yeni aramada doğru kategoride kalır", async (oldCategory, oldSub, category, subCategory, wantCategory, wantSub) => {
    db.etsyRadarListing.findMany.mockResolvedValue([{ listingId: "10001", category: oldCategory, subCategory: oldSub, price: null, imageUrl: null, rating: null, reviewCount: null, searchCount: 1 }]);
    expect((await POST(req("POST", { type: "search", category, subCategory, listings: [listing("10001")] }))).status).toBe(200);
    expect(db.etsyRadarListing.update.mock.calls[0][0].data).toMatchObject({ category: wantCategory, subCategory: wantSub });
  });
});
