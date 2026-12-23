import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { CHINA_CATEGORY_NAMES } from "@/lib/etsy/china-catalog";

const { auth, db } = vi.hoisted(() => ({
  auth: vi.fn(),
  db: {
    etsyRadarListing: { findMany: vi.fn(), count: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn() },
    etsyRadarShop: { findMany: vi.fn(), count: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { GET } from "@/app/api/etsy/radar/route";

const get = (query = "") => GET(new NextRequest(`http://localhost/api/etsy/radar${query}`), { params: Promise.resolve({}) });

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue({ user: { id: "seller-1", plan: "starter" } });
  db.etsyRadarListing.findMany.mockResolvedValue([]);
  db.etsyRadarListing.count.mockResolvedValue(0);
  db.etsyRadarListing.groupBy.mockResolvedValue([{ category: "Crochet", _count: { _all: 7 } }]);
  db.etsyRadarListing.aggregate.mockResolvedValue({ _max: { lastSeenAt: null } });
  db.etsyRadarShop.count.mockResolvedValue(0);
  db.etsyRadarShop.findMany.mockResolvedValue([]);
  db.$queryRaw.mockResolvedValue([]);
});

describe("Etsy radar API", () => {
  it("girişsiz 401, geçersiz sorgu 400, veritabanı hatası 500 döner", async () => {
    expect((await get("?category=Yok")).status).toBe(400);
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.etsyRadarListing.count.mockRejectedValue(new Error("db"));
    expect((await get()).status).toBe(500);
    auth.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });

  it("süzgeç listeyi daraltır, özeti ve kategori sayılarını değiştirmez", async () => {
    const body = await (await get("?category=Crochet&q=tavsan&onlyBestseller=1&page=3")).json();
    expect(db.etsyRadarListing.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { category: "Crochet", bestseller: true, title: { contains: "tavsan", mode: "insensitive" } },
      skip: 120,
      take: 60,
    }));
    expect(db.etsyRadarListing.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { category: { notIn: CHINA_CATEGORY_NAMES } } }));
    expect(db.etsyRadarListing.count).toHaveBeenCalledWith({ where: { category: "Crochet" } });
    expect(body.data.summary.categories).toEqual([{ name: "Crochet", productCount: 7 }]);
  });

  it.each([
    ["bestseller", { bestseller: "desc" }],
    ["searches", { searchCount: "desc" }],
    ["reviews", { reviewCount: { sort: "desc", nulls: "last" } }],
    ["newest", { firstSeenAt: "desc" }],
    ["rising", { score: "desc" }],
  ])("%s sıralaması veritabanında yapılır", async (sort, first) => {
    await get(`?sort=${sort}`);
    expect(db.etsyRadarListing.findMany.mock.calls[0][0].orderBy[0]).toEqual(first);
  });

  it("mağaza ürünlerini tek sorguyla getirir", async () => {
    const shop = { shopName: "A", dailySales: 11.333, discoveredAt: new Date("2026-12-23T00:00:00Z") };
    db.etsyRadarShop.findMany.mockResolvedValue([shop, { ...shop, shopName: "B", dailySales: null }]);
    db.$queryRaw.mockResolvedValue([{ shopName: "A", listingId: "1", title: "x", imageUrl: "https://i.etsystatic.com/1.jpg" }]);
    const { data } = await (await get("?tab=shops")).json();
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.etsyRadarListing.findMany).not.toHaveBeenCalled();
    expect(data.shops[0]).toMatchObject({ dailySales: 11.3, products: [{ listingId: "1" }] });
    expect(data.shops[1]).toMatchObject({ dailySales: null, products: [] });
  });

  const wheres = () => [db.etsyRadarListing.findMany, db.etsyRadarListing.count, db.etsyRadarListing.groupBy, db.etsyRadarListing.aggregate]
    .flatMap((fn) => fn.mock.calls.map(([args]) => args.where.category))
    .concat([db.etsyRadarShop.findMany, db.etsyRadarShop.count].flatMap((fn) => fn.mock.calls.map(([args]) => args.where.categories.some.category)));
  const runBothTabs = async (query: string) => {
    db.etsyRadarShop.findMany.mockResolvedValue([{ shopName: "A", dailySales: null, discoveredAt: new Date() }]);
    expect((await get(`?${query}`)).status).toBe(200);
    expect((await get(`?tab=shops&${query}`)).status).toBe(200);
  };

  it("varsayılan bölüm her sorguda Çin'i dışlar", async () => {
    await runBothTabs("");
    expect(wheres().length).toBeGreaterThan(10);
    for (const where of wheres()) expect(where).toEqual({ notIn: CHINA_CATEGORY_NAMES });
    const sql = db.$queryRaw.mock.calls[0][0];
    expect(sql.sql).toContain('"category" NOT IN');
    expect(sql.values).toEqual(expect.arrayContaining(CHINA_CATEGORY_NAMES));
  });

  it("yönetici olmayan Çin isteğinde 403 alır ve veritabanına gidilmez", async () => {
    expect((await get("?section=china")).status).toBe(403);
    expect(wheres()).toEqual([]);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("yönetici Çin bölümünde yalnız Çin listesini sorgular", async () => {
    vi.stubEnv("ADMIN_EMAIL", "admin@example.com");
    auth.mockResolvedValue({ user: { id: "a", email: "admin@example.com" } });
    await runBothTabs("section=china");
    vi.unstubAllEnvs();
    expect(wheres().length).toBeGreaterThan(10);
    for (const where of wheres()) expect(where).toEqual({ in: CHINA_CATEGORY_NAMES });
    expect(db.$queryRaw.mock.calls[0][0].sql).toMatch(/"category" IN/);
  });

  it("kategori yalnız kendi bölümünde geçerlidir", async () => {
    vi.stubEnv("ADMIN_EMAIL", "admin@example.com");
    auth.mockResolvedValue({ user: { id: "a", email: "admin@example.com" } });
    expect((await get("?category=Tak%C4%B1")).status).toBe(400);
    expect((await get("?section=china&category=Crochet")).status).toBe(400);
    vi.unstubAllEnvs();
  });
});
