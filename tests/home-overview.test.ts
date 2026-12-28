import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  order: { findMany: vi.fn(), count: vi.fn(), aggregate: vi.fn() },
  ebayAccount: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  listing: { count: vi.fn(), aggregate: vi.fn() },
  $queryRaw: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
// 1 USD = 0.8 GBP
vi.mock("@/lib/exchange-rate", () => ({ convertCurrency: async (n: number, from: string, to: string) => (from === to ? n : from === "USD" && to === "GBP" ? n * 0.8 : n / 0.8) }));

import { loadHomeOverview, periodRange } from "@/lib/home-overview";

const NOW = new Date(2026, 11, 28, 12);
const order = (over: Record<string, unknown> = {}, ebaySite = "EBAY_US", amazonMarket = "US") => ({
  id: "o", soldPrice: 30, netProfit: 5, amazonPaidTotal: null, amazonPriceAtSale: 20, sourceCostUsd: null, markupUsd: null,
  placedBy: null, autoOrderStatus: null, orderChargePaidAt: null, listing: { ebaySite, product: { amazonMarket } }, ...over,
});
const account = (over: Record<string, unknown> = {}) => ({
  id: "a", marketplace: "EBAY_US", isActive: true, needsReauth: false, shieldMode: "normal", sellingLimitQty: 100,
  sellingLimitAmount: 1000, sellingLimitCurrency: "USD", sellingLimitQtyLeft: 40, sellingLimitAmountLeft: 0, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.order.findMany.mockResolvedValue([]);
  db.order.count.mockResolvedValue(0);
  db.order.aggregate.mockResolvedValue({ _count: { _all: 0 }, _sum: { sourceCostUsd: null, markupUsd: null } });
  db.ebayAccount.findMany.mockResolvedValue([]);
  db.user.findUnique.mockResolvedValue({ autoUploadEnabled: true, botAutoOrder: true, creditBalanceUsd: 12 });
  db.listing.count.mockResolvedValue(0);
  db.listing.aggregate.mockResolvedValue({ _count: { _all: 0 }, _sum: { impressions30d: null, views30d: null, sales30d: null } });
  db.$queryRaw.mockResolvedValue([]);
});

describe("periodRange", () => {
  it("ay sınırları, Ocak → geçen yılın Aralık'ı", () => {
    const jan = new Date(2027, 0, 15, 10);
    expect(periodRange("month", jan)).toEqual({ gte: new Date(2027, 0, 1), lt: jan });
    expect(periodRange("last_month", jan)).toEqual({ gte: new Date(2026, 11, 1), lt: new Date(2027, 0, 1) });
    expect(jan.getTime() - periodRange("90d", jan).gte.getTime()).toBe(90 * 86_400_000);
  });
});

describe("satışlar", () => {
  it("ciro − maliyet − kesinti = kâr; bilinmeyen yalnız ciroya girer; para birimleri ayrı ve ciroya göre sıralı", async () => {
    db.order.findMany.mockResolvedValue([
      order(),
      order({ netProfit: null }),
      order({ soldPrice: null }),
      order({ soldPrice: 100, netProfit: 10, amazonPriceAtSale: null, sourceCostUsd: 50, markupUsd: 1, placedBy: "bot" }, "EBAY_GB", "UK"),
    ]);
    const { sales } = await loadHomeOverview("u", "month", NOW);
    expect(sales).toEqual([
      { currency: "GBP", orders: 1, revenue: 100, cost: 40.8, fees: 49.2, profit: 10, unknown: 0 },
      { currency: "USD", orders: 3, revenue: 60, cost: 20, fees: 5, profit: 5, unknown: 2 },
    ]);
    expect(db.order.findMany.mock.calls[0][0].where.fulfillmentStatus).toEqual({ notIn: ["cancelled", "refunded"] });
  });

  it("sayfa doluysa id imleciyle devam eder", async () => {
    db.order.findMany.mockResolvedValueOnce(Array.from({ length: 1000 }, (_, i) => order({ id: `o${i}` })));
    const { sales } = await loadHomeOverview("u", "month", NOW);
    expect(sales[0].orders).toBe(1000);
    expect(db.order.findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: "o999" }, skip: 1 });
  });
});

describe("limitler", () => {
  it("eBay'in kalanı ile kendi toplamımızın büyüğü; kalan yoksa tahmin; kapalı/bilinmeyen mağaza sayılmaz", async () => {
    db.ebayAccount.findMany.mockResolvedValue([
      account(),
      account({ id: "b", marketplace: "EBAY_GB", sellingLimitCurrency: null, sellingLimitQtyLeft: null, sellingLimitAmountLeft: null }),
      account({ id: "c", isActive: false }),
      account({ id: "d", sellingLimitQty: null }),
    ]);
    db.$queryRaw.mockResolvedValue([{ id: "a", qty: 64, amount: 900 }, { id: "b", qty: 7, amount: 70 }]);
    const res = await loadHomeOverview("u", "month", NOW);
    expect(res.limits).toEqual([
      { currency: "USD", qtyUsed: 64, qtyLimit: 100, amountUsed: 1000, amountLimit: 1000, exact: true },
      { currency: "GBP", qtyUsed: 7, qtyLimit: 100, amountUsed: 70, amountLimit: 1000, exact: false },
    ]);
    expect(db.$queryRaw.mock.calls[0][0].values).toEqual(["u", "a", "b", "ended", "pending_approval"]);
    expect(res.storeCount).toBe(4);
    expect(res.listings.automationOn).toBe(3);
  });
});

describe("trafik ve sorgu kapsamı", () => {
  it("veri yoksa null, sıfıra bölmede null", async () => {
    expect((await loadHomeOverview("u", "month", NOW)).traffic).toBeNull();
    db.listing.aggregate.mockResolvedValue({ _count: { _all: 2 }, _sum: { impressions30d: 300, views30d: 0, sales30d: 1 } });
    expect((await loadHomeOverview("u", "month", NOW)).traffic).toEqual({ impressions: 300, views: 0, ctrPct: 0, conversionPct: null });
  });

  it("her sorgu userId ile sınırlı", async () => {
    await loadHomeOverview("u", "90d", NOW);
    const calls = [db.order.findMany, db.order.count, db.order.aggregate, db.ebayAccount.findMany, db.listing.count, db.listing.aggregate].flatMap((f) => f.mock.calls);
    for (const [args] of calls) expect(args.where.userId).toBe("u");
    expect(db.user.findUnique.mock.calls[0][0].where).toEqual({ id: "u" });
  });
});
