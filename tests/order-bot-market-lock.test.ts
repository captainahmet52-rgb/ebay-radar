import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  userUpdateMany: vi.fn(),
  txOrderUpdateMany: vi.fn(),
  getOrderForPurchase: vi.fn(),
  notifyOrderProblem: vi.fn(),
  notifyOwner: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const tx = {
    user: { updateMany: m.userUpdateMany },
    order: { updateMany: m.txOrderUpdateMany },
    creditTransaction: { create: vi.fn() },
  };
  return {
    prisma: {
      order: { findMany: m.findMany, findFirst: m.findFirst, updateMany: m.updateMany },
      $transaction: async (cb: (t: typeof tx) => unknown) => cb(tx),
    },
  };
});
vi.mock("@/lib/ebay/fulfillment", () => ({ getOrderForPurchase: m.getOrderForPurchase }));
vi.mock("@/lib/ebay/fulfill-order", () => ({ pushTrackingToEbay: vi.fn() }));
vi.mock("@/lib/admin-notify", () => ({ notifyInsufficientBalance: vi.fn(async () => undefined) }));
vi.mock("@/lib/customer-notify", () => ({ notifyCustomerLowBalance: vi.fn(async () => true) }));
vi.mock("@/lib/ops/notify", () => ({ notifyOrderProblem: m.notifyOrderProblem, notifyOwner: m.notifyOwner }));
vi.mock("@/lib/ops/settings", () => ({ getZipList: vi.fn(async () => ["SW1A 1AA"]) }));
vi.mock("@/lib/order-bot/late-charge", () => ({ chargeLate: vi.fn() }));
vi.mock("@/lib/exchange-rate", () => ({
  convertCurrency: vi.fn(async () => 1.27),
  MARKET_CURRENCY: { US: "USD", UK: "GBP" },
}));

import { chargeBotOrder, claimNextBotOrder, resetClaimSkips } from "@/lib/order-bot/service";

const cand = (over: Record<string, unknown> = {}) => ({
  id: "o1",
  userId: "u1",
  ebayOrderId: "E-1",
  autoOrderStatus: null,
  shipToName: "Ann Lee",
  shipToLine1: "1 High St",
  shipToLine2: null,
  shipToCity: "London",
  shipToState: null,
  shipToZip: "SW1A 1AA",
  shipToCountry: "GB",
  shipToPhone: null,
  user: { creditBalanceUsd: 1000 },
  listing: { ebayAccountId: "acc1", ebayListingId: "L1", product: { asin: "B012345678", title: "T", amazonPrice: 20, amazonMarket: "UK" } },
  ...over,
});
const view = (over: Record<string, unknown> = {}) => ({
  paymentStatus: "PAID",
  cancelState: "NONE_REQUESTED",
  fulfillmentStatus: "NOT_STARTED",
  lineItemCount: 1,
  lineItems: [{ legacyItemId: "L1", quantity: 1 }],
  shipTo: { name: "Ann Lee", line1: "1 High St", zip: "SW1A 1AA", country: "GB" },
  ...over,
});

let candidates: unknown[];
let unsupported: unknown[];
beforeEach(() => {
  vi.clearAllMocks();
  resetClaimSkips();
  candidates = [cand()];
  unsupported = [];
  m.findMany.mockImplementation(async (arg: { where: Record<string, unknown> }) => {
    if (arg.where.managedStatus === "bot_placing") return [];
    if ((arg.where.listing as { product?: { amazonMarket?: { notIn?: unknown } } } | undefined)?.product?.amazonMarket?.notIn) return unsupported;
    const rows = candidates;
    candidates = [];
    return rows;
  });
  m.updateMany.mockResolvedValue({ count: 1 });
  m.getOrderForPurchase.mockResolvedValue(view());
});

const candidateWhere = () => m.findMany.mock.calls.map((c) => c[0].where).find((w) => w.shipToName)!;
const gateCall = () => m.updateMany.mock.calls.map((c) => c[0]).find((a) => a.data?.managedStatus === "bot_placing");

describe("claimNextBotOrder — ülke kilidi", () => {
  it("aday sorgusu yalnız kendi ülkesinin ürünü + 'verified' sipariş", async () => {
    await claimNextBotOrder("UK");
    const w = candidateWhere();
    expect(w.listing.product.amazonMarket).toBe("UK");
    expect(w.fulfillmentStatus).toBe("verified");
  });
  it("UK botu UK siparişi alır: domain amazon.co.uk, kapı da ülke + verified şartlı", async () => {
    const t = await claimNextBotOrder("UK");
    expect(t?.domain).toBe("https://www.amazon.co.uk");
    expect(t?.market).toBe("UK");
    const g = gateCall();
    expect(g.where.listing.product.amazonMarket).toBe("UK");
    expect(g.where.fulfillmentStatus).toBe("verified");
    expect(g.data.botMarket).toBe("UK");
  });
  it("geçersiz ülke → hata (varsayılan yok)", async () => {
    await expect(claimNextBotOrder("DE" as never)).rejects.toThrow();
  });
  it("desteklenmeyen ülke siparişi (DE) 'failed' + bir kez bildirim", async () => {
    unsupported = [cand({ id: "de1", listing: { ebayAccountId: "a", ebayListingId: "L", product: { asin: "B012345678", title: "T", amazonPrice: 5, amazonMarket: "DE" } } })];
    candidates = [];
    await claimNextBotOrder("US");
    const call = m.updateMany.mock.calls.map((c) => c[0]).find((a) => a.where.id === "de1");
    expect(call.data).toMatchObject({ autoOrderStatus: "failed", autoOrderError: expect.stringContaining("elle ver") });
    expect(m.notifyOrderProblem).toHaveBeenCalledTimes(1);
  });
});

describe("claimNextBotOrder — eBay son bakış", () => {
  it("2 adet → kapılmaz, failed + bildirim", async () => {
    m.getOrderForPurchase.mockResolvedValue(view({ lineItems: [{ legacyItemId: "L1", quantity: 2 }] }));
    expect(await claimNextBotOrder("UK")).toBeNull();
    expect(gateCall()).toBeUndefined();
    const f = m.updateMany.mock.calls.map((c) => c[0]).find((a) => a.data?.autoOrderStatus === "failed");
    expect(f.data.autoOrderError).toContain("2 adet");
    expect(m.notifyOrderProblem).toHaveBeenCalled();
  });
  it("iptal istenmiş → kapılmaz", async () => {
    m.getOrderForPurchase.mockResolvedValue(view({ cancelState: "CANCEL_REQUESTED" }));
    expect(await claimNextBotOrder("UK")).toBeNull();
    expect(gateCall()).toBeUndefined();
  });
  it("ödeme bekliyor → kapılmaz, siparişe dokunulmaz; sonraki turda eBay'e tekrar sorulmaz", async () => {
    m.getOrderForPurchase.mockResolvedValue(view({ paymentStatus: "PENDING" }));
    expect(await claimNextBotOrder("UK")).toBeNull();
    expect(m.updateMany).not.toHaveBeenCalled();
    candidates = [cand()];
    await claimNextBotOrder("UK");
    expect(m.getOrderForPurchase).toHaveBeenCalledTimes(1);
  });
  it("eBay hatası → kapılmaz, siparişe dokunulmaz", async () => {
    m.getOrderForPurchase.mockRejectedValue(new Error("eBay 500"));
    expect(await claimNextBotOrder("UK")).toBeNull();
    expect(m.updateMany).not.toHaveBeenCalled();
  });
  it("ebayOrderId yoksa elle", async () => {
    candidates = [cand({ ebayOrderId: null })];
    expect(await claimNextBotOrder("UK")).toBeNull();
    expect(m.getOrderForPurchase).not.toHaveBeenCalled();
    expect(m.updateMany.mock.calls[0][0].data.autoOrderStatus).toBe("failed");
  });
  it("adres eBay'de değişmişse siparişe yazılır ve bota yeni adres gider", async () => {
    m.getOrderForPurchase.mockResolvedValue(view({ shipTo: { name: "Ann Lee", line1: "9 New Rd", zip: "N1 9GU", country: "GB" } }));
    const t = await claimNextBotOrder("UK");
    expect(t?.shipTo).toMatchObject({ line1: "9 New Rd", zip: "N1 9GU" });
    expect(gateCall().data).toMatchObject({ shipToLine1: "9 New Rd", shipToZip: "N1 9GU" });
  });
  it("bakiye yetmiyorsa eBay'e hiç bakılmaz (önce bakiye)", async () => {
    candidates = [cand({ user: { creditBalanceUsd: 0 } })];
    expect(await claimNextBotOrder("UK")).toBeNull();
    expect(m.getOrderForPurchase).not.toHaveBeenCalled();
  });
  it("bekleyen siparişler listeyi tıkamaz: ilk sayfa bekliyorsa sonraki sayfadaki sipariş alınır", async () => {
    const waiting = Array.from({ length: 20 }, (_, i) => cand({ id: `w${i}` }));
    let page = 0;
    m.findMany.mockImplementation(async (arg: { where: Record<string, unknown> }) => {
      if (arg.where.managedStatus === "bot_placing") return [];
      if ((arg.where.listing as { product?: { amazonMarket?: { notIn?: unknown } } } | undefined)?.product?.amazonMarket?.notIn) return [];
      page++;
      return page === 1 ? waiting : page === 2 ? [cand({ id: "ready" })] : [];
    });
    m.getOrderForPurchase.mockResolvedValue(view());
    for (let i = 0; i < 20; i++) m.getOrderForPurchase.mockResolvedValueOnce(view({ paymentStatus: "PENDING" }));
    const t = await claimNextBotOrder("UK");
    expect(t?.orderId).toBe("ready");
    const second = m.findMany.mock.calls.map((c) => c[0].where).filter((w) => w.shipToName)[1];
    expect(second.id.notIn).toHaveLength(20);
  });
});

describe("chargeBotOrder — verified şartı", () => {
  it("sipariş okuması 'verified' ister (LIVE_ORDER ile birlikte)", async () => {
    m.findFirst.mockResolvedValue(null);
    await chargeBotOrder("o1", 25, null);
    expect(m.findFirst.mock.calls[0][0].where).toMatchObject({ id: "o1", managedStatus: "bot_placing", fulfillmentStatus: "verified", trackingNumber: null });
  });
  it("para kapısı da 'verified' ister", async () => {
    m.findFirst.mockResolvedValue({
      id: "o1",
      userId: "u1",
      ebayOrderId: "E-1",
      botMarket: "UK",
      listing: { product: { amazonPrice: 20, lastScrapedAt: new Date(), title: "T" } },
    });
    m.userUpdateMany.mockResolvedValue({ count: 1 });
    m.txOrderUpdateMany.mockResolvedValue({ count: 1 });
    const r = await chargeBotOrder("o1", 20, null);
    expect(r.allow).toBe(true);
    expect(m.txOrderUpdateMany.mock.calls[0][0].where).toMatchObject({ fulfillmentStatus: "verified" });
  });
});
