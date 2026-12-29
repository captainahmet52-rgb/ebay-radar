import { beforeEach, describe, expect, it, vi } from "vitest";

const { accountFind, listingFind, eventCreate, get, post, clientArgs } = vi.hoisted(() => ({
  accountFind: vi.fn(), listingFind: vi.fn(), eventCreate: vi.fn(), get: vi.fn(), post: vi.fn(), clientArgs: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { ebayAccount: { findUnique: accountFind }, listing: { findMany: listingFind }, listingEvent: { create: eventCreate } },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: vi.fn().mockResolvedValue("t") }));
vi.mock("@/lib/ebay/client", () => ({
  EbayClient: class {
    constructor(...a: unknown[]) { clientArgs(...a); }
    get = get;
    post = post;
  },
}));

import { bestOffer, sendAutoOffers } from "@/lib/ebay/auto-offers";
import { calculateEbayPrice, computeSaleProfit } from "@/lib/repricer";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";

const FEE = 0.136;
const EXTRA = 0.0655; // yurt dışı %1.55 + reklam %5
const priced = (cost: number, margin = 0.15) => calculateEbayPrice(cost, FEE, margin, resolveEbayMarketplace("EBAY_US"), EXTRA).ebayPrice;
const input = (cost: number, price = priced(cost)) => ({ price, cost, commission: FEE, ebaySite: "EBAY_US", extraRate: EXTRA, userMinProfit: 0 });

describe("bestOffer", () => {
  it("hiçbir teklif, Amazon'da %10 vergi ödense bile zarar ettirmez", () => {
    let offers = 0;
    for (let cost = 3; cost <= 400; cost += 0.37) {
      for (const margin of [0.02, 0.05, 0.1, 0.15, 0.25]) {
        const i = input(cost, priced(cost, margin));
        const o = bestOffer(i);
        if (!o) continue;
        offers++;
        expect(computeSaleProfit(o.price, cost * 1.1, FEE, "EBAY_US", EXTRA).netProfit).toBeGreaterThan(0);
        expect(o.price).toBeLessThanOrEqual(i.price * 0.95 + 1e-9); // eBay alt sınırı %5
        expect(o.price).toBeGreaterThanOrEqual(i.price * 0.9 - 0.011);
      }
    }
    expect(offers).toBeGreaterThan(100);
  });
  it("kâr payı bol ürüne en fazla %10 verir", () => {
    expect(bestOffer(input(50, priced(50, 0.3)))?.pct).toBe(10);
  });
  it("marjı düşük ürüne teklif vermez", () => {
    expect(bestOffer(input(50, priced(50, 0.05)))).toBeNull();
  });
  it("satıcının en az kâr ayarına uyar", () => {
    const i = input(50);
    expect(bestOffer(i)).not.toBeNull();
    expect(bestOffer({ ...i, userMinProfit: 11 })).toBeNull();
  });
  it("fiyat ya da maliyet yoksa teklif vermez", () => {
    expect(bestOffer(input(0, 20))).toBeNull();
    expect(bestOffer(input(20, 0))).toBeNull();
  });
});

const NOW = new Date("2026-12-29T00:00:00Z");
const account = { id: "a", marketplace: "EBAY_US", isActive: true, needsReauth: false, autoOfferEnabled: true, adsEnabled: true, adRatePct: 5, adCampaignId: "c" };
const listing = (id: string, over = {}) => ({
  id: `l${id}`, userId: "u", productId: "p", ebayListingId: id, ebaySite: "EBAY_US", currentPrice: priced(50),
  product: { amazonPrice: 50, amazonMarket: "US", ebayFeeRate: FEE }, user: { uploadMinProfitAmount: 0, ebayIntlFeePct: 1.55 }, ...over,
});

describe("sendAutoOffers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    accountFind.mockResolvedValue(account);
    get.mockResolvedValue({ eligibleItems: [{ listingId: "1" }, { listingId: "2" }] });
    post.mockResolvedValue({ offers: [{}, {}] });
    listingFind.mockResolvedValue([listing("1")]);
  });

  it("ayar kapalıysa eBay'e hiç gitmez", async () => {
    accountFind.mockResolvedValue({ ...account, autoOfferEnabled: false });
    expect(await sendAutoOffers("a", NOW)).toEqual({ eligible: 0, sent: 0, skipped: 0, failed: 0 });
    expect(get).not.toHaveBeenCalled();
  });
  it("sabit tutar gönderir, kaydını yazar, süzgece takılanı atlar", async () => {
    expect(await sendAutoOffers("a", NOW)).toEqual({ eligible: 2, sent: 1, skipped: 1, failed: 0 });
    const item = post.mock.calls[0][1].offeredItems[0];
    expect(item).toEqual({ listingId: "1", quantity: 1, price: { currency: "USD", value: expect.stringMatching(/^\d+\.\d{2}$/) } });
    expect(eventCreate.mock.calls[0][0].data).toMatchObject({ type: "auto_offer", listingId: "l1", newValue: Number(item.price.value) });
    expect(clientArgs.mock.calls[0][4]).toBe("EBAY_US");
  });
  it("yalnız stokta ve fiyatı son 12 saatte okunmuş ürünü sorar", async () => {
    await sendAutoOffers("a", NOW);
    expect(listingFind.mock.calls[0][0].where).toMatchObject({
      status: "active", isLegacy: false, variationGroupId: null,
      product: { amazonStockStatus: "in_stock", lastScrapedAt: { gte: new Date("2026-12-28T12:00:00Z") } },
    });
  });
  it("204 (ilgilenen yok) hata değildir", async () => {
    get.mockResolvedValue(undefined);
    expect((await sendAutoOffers("a", NOW)).eligible).toBe(0);
    expect(post).not.toHaveBeenCalled();
  });
  it("bir ilandaki eBay hatası diğerini durdurmaz", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    listingFind.mockResolvedValue([listing("1"), listing("2")]);
    post.mockRejectedValueOnce(new Error("400"));
    expect(await sendAutoOffers("a", NOW)).toMatchObject({ sent: 1, failed: 1 });
  });
});
