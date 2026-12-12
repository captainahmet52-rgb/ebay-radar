import { beforeEach, describe, expect, it, vi } from "vitest";

const order = vi.hoisted(() => ({ updateMany: vi.fn(), findFirst: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { order, $transaction: vi.fn() } }));
vi.mock("@/lib/ops/notify", () => ({ notifyOwner: vi.fn() }));
vi.mock("@/lib/exchange-rate", () => ({ convertCurrency: vi.fn(async () => 1.25), MARKET_CURRENCY: { US: "USD", UK: "GBP" } }));
vi.mock("@/lib/order-bot/service", () => ({
  BOT_DOMAINS: { US: "https://www.amazon.com", UK: "https://www.amazon.co.uk" },
  LIVE_ORDER: { fulfillmentStatus: { notIn: ["cancelled", "fulfilled"] }, trackingNumber: null },
  CHARGE_CLEARED: {},
  markBotOrderPlaced: vi.fn(),
}));

import {
  BALANCE_WAITING_TEXT,
  claimForOperator,
  KaptanError,
  kaptanStatus,
  lockFlags,
  operatorPlaceOrder,
  releaseOperatorClaim,
  resolveBotCheck,
  retryWithBot,
  sanitizeOperatorError,
} from "@/lib/kaptan/orders";
import { HIGH_TOTAL_RATIO, needsHighTotalConfirm, planLateCharge } from "@/lib/order-bot/pricing";
import { scannerPrimaryBlockers } from "@/lib/scanner/primary-guard";

beforeEach(() => {
  order.updateMany.mockReset();
  order.findFirst.mockReset();
});

describe("sanitizeOperatorError", () => {
  it("returns null for empty input", () => {
    expect(sanitizeOperatorError(null)).toBeNull();
    expect(sanitizeOperatorError("")).toBeNull();
  });

  it("masks currency amounts", () => {
    expect(sanitizeOperatorError("Bot: toplam $24.50 sınır £19.99 ve € 5")).toBe("Bot: toplam … sınır … ve …");
  });

  it("replaces the whole message when it mentions balance", () => {
    expect(sanitizeOperatorError("Ücret çekilemedi: satıcı bakiyesi yetersiz ($12.30)")).toBe(BALANCE_WAITING_TEXT);
    expect(sanitizeOperatorError("Bakiye yetersiz — $5.00 gerekli")).toBe(BALANCE_WAITING_TEXT);
  });

  it("keeps messages without money untouched", () => {
    expect(sanitizeOperatorError("Bot: ürün stokta yok")).toBe("Bot: ürün stokta yok");
  });
});

describe("needsHighTotalConfirm", () => {
  it("asks for confirmation only above 2x the limit", () => {
    expect(HIGH_TOTAL_RATIO).toBe(2);
    expect(needsHighTotalConfirm(20, 10)).toBe(false);
    expect(needsHighTotalConfirm(20.01, 10)).toBe(true);
    expect(needsHighTotalConfirm(5, 10)).toBe(false);
  });

  it("never asks when the limit is unknown", () => {
    expect(needsHighTotalConfirm(100, 0)).toBe(false);
  });
});

describe("kaptanStatus operator_placing", () => {
  const base = { managedStatus: "awaiting_admin", amazonOrderId: null, trackingNumber: null, fulfillmentStatus: "pending" };

  it("labels a claimed order 'Kaptan veriyor'", () => {
    expect(kaptanStatus({ ...base, autoOrderStatus: "operator_placing" })).toEqual({ key: "operator_placing", label: "Kaptan veriyor", tone: "info" });
  });

  it("cancelled wins over the claim", () => {
    expect(kaptanStatus({ ...base, autoOrderStatus: "operator_placing", fulfillmentStatus: "cancelled" }).key).toBe("cancelled");
  });
});

describe("lockFlags", () => {
  it("marks the claimer as mine and others as locked-by-other", () => {
    expect(lockFlags("operator_placing", "u1", "u1")).toEqual({ lockedByMe: true, lockedByOther: false });
    expect(lockFlags("operator_placing", "u1", "u2")).toEqual({ lockedByMe: false, lockedByOther: true });
  });

  it("is unlocked for other statuses", () => {
    expect(lockFlags("failed", "u1", "u1")).toEqual({ lockedByMe: false, lockedByOther: false });
  });
});

describe("planLateCharge", () => {
  const base = { lastCheckedAt: new Date(), usdPerLocal: 1, now: new Date() };

  it("charges the LIMIT when the total is unknown", () => {
    // limit = 20 * 1.15 + 1.5 = 24.5, +$1 fee
    const p = planLateCharge({ ...base, totalLocal: null, knownPriceLocal: 20 });
    expect(p).toMatchObject({ kind: "charge", basis: "limit", chargeUsd: 25.5, absorbedUsd: 0 });
  });

  it("is unknown when neither total nor price is known", () => {
    expect(planLateCharge({ ...base, totalLocal: null, knownPriceLocal: null })).toEqual({ kind: "unknown" });
  });

  it("uses the given total (no cap) when known", () => {
    const p = planLateCharge({ ...base, totalLocal: 40, knownPriceLocal: 20 });
    expect(p).toMatchObject({ kind: "charge", basis: "total", chargeUsd: 41 });
  });
});

describe("scannerPrimaryBlockers", () => {
  it("allows when every tracked market has capacity and an online agent", () => {
    expect(scannerPrimaryBlockers([{ market: "US", products: 100, enough: true, onlineStockAgents: 2 }])).toEqual([]);
  });

  it("ignores markets with no products", () => {
    expect(scannerPrimaryBlockers([{ market: "UK", products: 0, enough: true, onlineStockAgents: 0 }])).toEqual([]);
  });

  it("blocks when no agent is online or capacity is short", () => {
    const b = scannerPrimaryBlockers([
      { market: "US", products: 10, enough: true, onlineStockAgents: 0 },
      { market: "UK", products: 10, enough: false, onlineStockAgents: 1 },
    ]);
    expect(b).toHaveLength(2);
    expect(b[0]).toContain("US");
    expect(b[1]).toContain("UK");
  });
});

describe("operator claim flow (mocked prisma)", () => {
  it("claim fails with 409 when nothing was updated", async () => {
    order.updateMany.mockResolvedValue({ count: 0 });
    await expect(claimForOperator("o1", "u1")).rejects.toMatchObject({ status: 409 });
  });

  it("claim only targets claimable, live, uncancelled orders and sets the lock", async () => {
    order.updateMany.mockResolvedValue({ count: 1 });
    await claimForOperator("o1", "u1");
    const arg = order.updateMany.mock.calls[0][0];
    expect(arg.data).toEqual({ autoOrderStatus: "operator_placing", placedByUserId: "u1" });
    const json = JSON.stringify(arg.where);
    expect(json).toContain("awaiting_admin");
    expect(json).toContain("cancelled");
    expect(json).toContain("failed");
  });

  it("release by a non-admin is limited to the claimer", async () => {
    order.updateMany.mockResolvedValue({ count: 1 });
    await releaseOperatorClaim("o1", "u1", false);
    expect(order.updateMany.mock.calls[0][0].where.placedByUserId).toBe("u1");
    await releaseOperatorClaim("o1", "admin", true);
    expect(order.updateMany.mock.calls[1][0].where.placedByUserId).toBeUndefined();
  });

  it("retry never targets operator_placing orders", async () => {
    order.updateMany.mockResolvedValue({ count: 1 });
    await retryWithBot("o1");
    expect(order.updateMany.mock.calls[0][0].where.autoOrderStatus.in).not.toContain("operator_placing");
  });

  it("placing requires the order to be locked by this operator", async () => {
    order.findFirst.mockResolvedValue(null);
    const err = await operatorPlaceOrder("o1", "u1", "123-1234567-1234567", 20).catch((e) => e);
    expect(err).toBeInstanceOf(KaptanError);
    expect(err.status).toBe(409);
    const where = JSON.stringify(order.findFirst.mock.calls[0][0].where);
    expect(where).toContain("operator_placing");
    expect(where).toContain("u1");
  });

  it("asks for confirmation when the total is more than 2x the expected limit", async () => {
    order.findFirst.mockResolvedValue({
      id: "o1",
      userId: "s1",
      ebayOrderId: "e1",
      listing: { product: { amazonMarket: "US", amazonPrice: 10, lastScrapedAt: new Date() } },
    });
    const err = await operatorPlaceOrder("o1", "u1", "123-1234567-1234567", 100).catch((e) => e);
    expect(err).toMatchObject({ status: 409, code: "HIGH_TOTAL" });
    expect(err.message).not.toMatch(/\$|USD/);
  });

  it("requires a total to resolve an uncharged check order as placed", async () => {
    order.findFirst.mockResolvedValue({ botReservedUsd: null });
    const err = await resolveBotCheck("o1", true, "123-1234567-1234567").catch((e) => e);
    expect(err).toMatchObject({ status: 400, code: "NEED_TOTAL" });
  });
});
