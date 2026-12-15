import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notifyCustomerLowBalance: vi.fn(),
  notifyInsufficientBalance: vi.fn(),
  notifyOwner: vi.fn(),
  chargeLate: vi.fn(),
  orderFindUnique: vi.fn(),
  orderFindFirst: vi.fn(),
  txUserUpdateMany: vi.fn(),
}));

vi.mock("@/lib/customer-notify", () => ({ notifyCustomerLowBalance: mocks.notifyCustomerLowBalance }));
vi.mock("@/lib/admin-notify", () => ({
  notifyInsufficientBalance: mocks.notifyInsufficientBalance,
}));
vi.mock("@/lib/ops/notify", () => ({ notifyOwner: mocks.notifyOwner }));
vi.mock("@/lib/order-bot/late-charge", () => ({ chargeLate: mocks.chargeLate }));
// Çevirme şu an kapalı; cüzdan düşme yolunu test etmek için sağlayıcı AÇIK varsayılır (Aquiline sonrası).
vi.mock("@/lib/tracking", () => ({
  convertTracking: vi.fn(),
  isTrackingConversionEnabled: () => true,
  TRACKING_CONVERSION_FEE_USD: 0.43,
  TrackingConversionDisabledError: class extends Error {},
}));
vi.mock("@/lib/ebay/fulfillment", () => ({ createShippingFulfillment: vi.fn() }));
vi.mock("@/lib/exchange-rate", () => ({ convertCurrency: vi.fn(async () => 1), MARKET_CURRENCY: { US: "USD" } }));
vi.mock("@/lib/order-bot/service", () => ({
  BOT_DOMAINS: {},
  LIVE_ORDER: {},
  CHARGE_CLEARED: {},
  markBotOrderPlaced: vi.fn(),
}));
vi.mock("@/lib/prisma", () => {
  const tx = {
    user: { updateMany: mocks.txUserUpdateMany },
    order: { updateMany: vi.fn(async () => ({ count: 1 })), update: vi.fn(async () => ({})) },
    creditTransaction: { create: vi.fn() },
  };
  return {
    prisma: {
      order: { findUnique: mocks.orderFindUnique, findFirst: mocks.orderFindFirst },
      $transaction: async (cb: (t: typeof tx) => unknown) => cb(tx),
    },
  };
});

import { claimTrackingForOrder, InsufficientWalletError } from "@/lib/ebay/fulfill-order";
import { operatorPlaceOrder } from "@/lib/kaptan/orders";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.notifyCustomerLowBalance.mockResolvedValue(true);
  mocks.notifyInsufficientBalance.mockResolvedValue(undefined);
});

describe("bakiye yetersiz yolları müşteriyi bilgilendirir", () => {
  it("takip kodu oluşturma: bakiye yetmezse hem admin hem müşteri bildirimi, InsufficientWalletError", async () => {
    mocks.orderFindUnique.mockResolvedValue({ id: "o1", userId: "s1", ebayOrderId: "e1", ebayLineItemId: "l1", trackingNumber: null });
    mocks.txUserUpdateMany.mockResolvedValue({ count: 0 });
    await expect(claimTrackingForOrder("o1")).rejects.toBeInstanceOf(InsufficientWalletError);
    expect(mocks.notifyInsufficientBalance).toHaveBeenCalledWith("s1", "takip kodu oluşturma");
    expect(mocks.notifyCustomerLowBalance).toHaveBeenCalledWith("s1", "takip kodu oluşturma", 0.43);
  });

  it("Kaptan elle sipariş verdi, bakiye yetmedi (due): müşteriye bakiye uyarısı + sahibe acil", async () => {
    mocks.orderFindFirst.mockResolvedValue({
      id: "o1",
      userId: "s1",
      ebayOrderId: "e1",
      listing: { product: { amazonMarket: "US", amazonPrice: 10, lastScrapedAt: new Date() } },
    });
    mocks.chargeLate.mockResolvedValue("due");
    const r = await operatorPlaceOrder("o1", "k1", "123-1234567-1234567", 10);
    expect(r.chargedUsd).toBeNull();
    expect(mocks.notifyCustomerLowBalance).toHaveBeenCalledTimes(1);
    const [userId, context, due] = mocks.notifyCustomerLowBalance.mock.calls[0];
    expect(userId).toBe("s1");
    expect(context).toBe("sipariş ücretinin tahsili");
    expect(due).toBeGreaterThan(10);
    expect(mocks.notifyOwner).toHaveBeenCalledWith("urgent", expect.stringContaining("bakiyesi yetmedi"));
  });

  it("ücret çekildiyse (paid) müşteriye bakiye uyarısı gitmez", async () => {
    mocks.orderFindFirst.mockResolvedValue({
      id: "o1",
      userId: "s1",
      ebayOrderId: "e1",
      listing: { product: { amazonMarket: "US", amazonPrice: 10, lastScrapedAt: new Date() } },
    });
    mocks.chargeLate.mockResolvedValue("paid");
    await operatorPlaceOrder("o1", "k1", "123-1234567-1234567", 10);
    expect(mocks.notifyCustomerLowBalance).not.toHaveBeenCalled();
  });
});
