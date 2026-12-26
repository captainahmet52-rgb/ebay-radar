import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), updateMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { order: { findUnique: m.find, updateMany: m.updateMany } } }));
// 1 GBP = 1.25 USD
vi.mock("@/lib/exchange-rate", async (orig) => ({
  ...(await orig<typeof import("@/lib/exchange-rate")>()),
  convertCurrency: vi.fn(async (n: number, from: string, to: string) =>
    from === to ? n : from === "GBP" ? n * 1.25 : n / 1.25
  ),
}));

import { computeRealProfit, recomputeOrderProfit } from "@/lib/orders/real-profit";
import { computeSaleProfit } from "@/lib/repricer";
import { resolveExtraCosts } from "@/lib/cross-market";

const user = { ebayIntlFeePct: 1.55, ebayFxFeePct: 3, crossExtraPct: 4, crossExtraFixed: 2 };
const base = {
  id: "o1",
  soldPrice: 100,
  fulfillmentStatus: "verified",
  amazonPriceAtSale: 50,
  amazonPaidTotal: null,
  sourceCostUsd: null,
  markupUsd: null,
  placedBy: null,
  ebayFeeActual: null,
  soldViaAd: null,
  adRatePct: null,
};
const order = (o: object = {}, listing: object = {}, market = "US") => ({
  ...base,
  ...o,
  listing: { ebaySite: "EBAY_US", user, product: { amazonMarket: market, ebayFeeRate: 0.13 }, ...listing },
});
const written = async (o: object, opts?: { clearIfUnknown?: boolean }) => {
  m.find.mockResolvedValue(o);
  await recomputeOrderProfit("o1", opts);
  return m.updateMany.mock.calls[0]?.[0].data.netProfit;
};
const extra = resolveExtraCosts(user, "US", "EBAY_US").extraRate;
const estimate = (cost: number) => computeSaleProfit(100, cost, 0.13, "EBAY_US", extra).netProfit;

beforeEach(() => {
  vi.clearAllMocks();
  m.updateMany.mockResolvedValue({ count: 1 });
});

describe("maliyet kaynağı", () => {
  it("eski sipariş (yeni alanlar boş): bugünkü tahminle aynı", async () => {
    expect(await written(order())).toBe(estimate(50));
  });
  it("gerçek ödenen tutar tahminin önünde", async () => {
    expect(await written(order({ amazonPaidTotal: 40, placedBy: "bot", sourceCostUsd: 45 }))).toBe(estimate(40));
  });
  it("bot/Kaptan: müşteriden alınan sourceCostUsd + markup", async () => {
    expect(await written(order({ placedBy: "operator", sourceCostUsd: 45, markupUsd: 1 }))).toBe(estimate(46));
  });
  it("satıcının kendi siparişinde sourceCostUsd kullanılmaz", async () => {
    expect(await written(order({ placedBy: "seller", sourceCostUsd: 1 }))).toBe(estimate(50));
  });
  it("gerçek ücret + reklam", async () => {
    expect(await written(order({ ebayFeeActual: 15, soldViaAd: true, adRatePct: 5 }))).toBe(100 - 50 - 15 - 5);
  });
  it("UK kaynak → US satış: çevrim, sabit tampon; gerçek ücrette yalnız çapraz yüzde kalır", async () => {
    // tahmin: (50 + 2) * 1.25
    const ukExtra = resolveExtraCosts(user, "UK", "EBAY_US").extraRate;
    expect(await written(order({}, {}, "UK"))).toBe(computeSaleProfit(100, 65, 0.13, "EBAY_US", ukExtra).netProfit);
    m.updateMany.mockClear();
    // ödenen 40 GBP = 50 USD (sabit tampon yok); 100 - 50 - 15 - %4
    expect(await written(order({ amazonPaidTotal: 40, ebayFeeActual: 15 }, {}, "UK"))).toBe(31);
  });
  it("UK mağazada USD bot maliyeti GBP'ye çevrilir", async () => {
    expect(await written(order({ placedBy: "bot", sourceCostUsd: 49, markupUsd: 1, ebayFeeActual: 10 }, { ebaySite: "EBAY_GB" }, "UK"))).toBe(50);
  });
});

describe("dokunulmayanlar", () => {
  it.each([{ soldPrice: null }, { fulfillmentStatus: "cancelled" }, { amazonPriceAtSale: null }])("%o", async (o) => {
    expect(await written(order(o))).toBeUndefined();
    expect(m.updateMany).not.toHaveBeenCalled();
  });
  it("elle tutar silindi, başka kaynak yok: kâr boşalır", async () => {
    expect(await written(order({ amazonPriceAtSale: null }), { clearIfUnknown: true })).toBeNull();
  });
  it("girdi arada değiştiyse taze veriyle tekrar yazar", async () => {
    m.updateMany.mockResolvedValueOnce({ count: 0 });
    m.find.mockResolvedValue(order());
    await recomputeOrderProfit("o1");
    expect(m.find).toHaveBeenCalledTimes(2);
  });
  it("reklam oranı yoksa reklam ücreti yok", () => {
    expect(
      computeRealProfit({ soldPrice: 10, cost: 5, feeRate: 0.1, ebaySite: "EBAY_US", extraRate: 0, crossRate: 0, ebayFeeActual: 1, soldViaAd: true })
    ).toBe(4);
  });
});
