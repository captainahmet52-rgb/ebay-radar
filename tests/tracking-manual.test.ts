import { beforeEach, describe, it, expect, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userId: "u1" as string | null,
  userUpdateMany: vi.fn(),
  userUpdate: vi.fn(),
  txCreate: vi.fn(),
  transaction: vi.fn(),
  orderFindUnique: vi.fn(),
  orderFindFirst: vi.fn(),
  orderUpdate: vi.fn(),
  amazonOrderFindFirst: vi.fn(),
  amazonOrderUpdateMany: vi.fn(),
  notifyInsufficientBalance: vi.fn(),
  notifyCustomerLowBalance: vi.fn(),
}));

// next-auth vitest'te çözülmez: requireAuth'un geçişli hâli
vi.mock("@/lib/api-helpers", () => ({
  requireAuth:
    (handler: (req: unknown, ctx: { userId: string; params: Promise<{ id: string }> }) => unknown) =>
    async (req: unknown, routeCtx: { params: Promise<{ id: string }> }) => {
      if (!mocks.userId) return new Response(JSON.stringify({ error: "Giriş gerekli" }), { status: 401 });
      return handler(req, { userId: mocks.userId, params: routeCtx.params });
    },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { updateMany: mocks.userUpdateMany, update: mocks.userUpdate },
    creditTransaction: { create: mocks.txCreate },
    order: { findUnique: mocks.orderFindUnique, findFirst: mocks.orderFindFirst, update: mocks.orderUpdate },
    amazonOrder: { findFirst: mocks.amazonOrderFindFirst, updateMany: mocks.amazonOrderUpdateMany },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/admin-notify", () => ({
  notifyInsufficientBalance: mocks.notifyInsufficientBalance,
  notifyLowBalanceIfNeeded: vi.fn(),
}));
vi.mock("@/lib/customer-notify", () => ({ notifyCustomerLowBalance: mocks.notifyCustomerLowBalance }));
vi.mock("@/lib/ebay/fulfillment", () => ({ createShippingFulfillment: vi.fn() }));

import { findCarrier, isPlausibleTrackingNumber } from "@/lib/carriers";
import {
  convertTracking,
  isTrackingConversionEnabled,
  TrackingConversionDisabledError,
} from "@/lib/tracking";
import { claimTrackingForOrder, fulfillEbayOrder, setOrderTracking } from "@/lib/ebay/fulfill-order";
import { POST as convertTrackingRoute } from "@/app/api/amazon/orders/[id]/convert-tracking/route";
import { POST as payTrackingRoute } from "@/app/api/orders/[id]/pay-tracking/route";
import { POST as fulfillRoute } from "@/app/api/orders/[id]/fulfill/route";

const DISABLED_MSG = "Takip numarası çevirme şu an kapalı — takip numarasını elle ya da eklentiden gir";
const ctx = { params: Promise.resolve({ id: "o1" }) } as never;
const req = () => new Request("http://localhost/x", { method: "POST" }) as never;

function expectNothingCharged() {
  expect(mocks.userUpdateMany).not.toHaveBeenCalled();
  expect(mocks.userUpdate).not.toHaveBeenCalled();
  expect(mocks.txCreate).not.toHaveBeenCalled();
  expect(mocks.transaction).not.toHaveBeenCalled();
  expect(mocks.notifyInsufficientBalance).not.toHaveBeenCalled();
  expect(mocks.notifyCustomerLowBalance).not.toHaveBeenCalled();
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => {
    if (typeof m === "function" && "mockReset" in m) m.mockReset();
  });
  mocks.userId = "u1";
});

describe("kargo firmaları", () => {
  it("serbest yazılanı tanır", () => {
    expect(findCarrier("usps")?.ebayCode).toBe("USPS");
    expect(findCarrier("U.S. Postal Service")?.ebayCode).toBe("USPS");
    expect(findCarrier("FedEx Ground")?.ebayCode).toBe("FedEx");
    expect(findCarrier("Aquiline")?.ebayCode).toBe("Aquiline");
    expect(findCarrier("AMZL")?.key).toBe("amazon");
    expect(findCarrier("Royal Mail")?.ebayCode).toBe("RoyalMail");
    expect(findCarrier("bilinmeyen")).toBeNull();
  });

  it("takip numarası biçimi", () => {
    expect(isPlausibleTrackingNumber("9400 1000 0000 0000 0000 00")).toBe(true);
    expect(isPlausibleTrackingNumber("TBA123456789000")).toBe(true);
    expect(isPlausibleTrackingNumber("123")).toBe(false);
    expect(isPlausibleTrackingNumber("<script>")).toBe(false);
  });
});

describe("takip çevirme kapalı ve ücretsiz", () => {
  it("çevirme kapalı; convertTracking TrackingConversionDisabledError fırlatır", async () => {
    expect(isTrackingConversionEnabled()).toBe(false);
    await expect(convertTracking("X")).rejects.toBeInstanceOf(TrackingConversionDisabledError);
    await expect(convertTracking("X")).rejects.toThrow(DISABLED_MSG);
  });

  it("claimTrackingForOrder: ücret/rezervasyon/bildirim YOK, hata fırlatır", async () => {
    mocks.orderFindUnique.mockResolvedValue({
      id: "o1", userId: "u1", ebayOrderId: "e1", ebayLineItemId: "l1", trackingNumber: null,
    });
    await expect(claimTrackingForOrder("o1")).rejects.toBeInstanceOf(TrackingConversionDisabledError);
    expectNothingCharged();
  });

  it("fulfillEbayOrder (oto-kargolama): çevirme kapalıyken ücret yok", async () => {
    mocks.orderFindUnique.mockResolvedValue({
      id: "o1", userId: "u1", ebayOrderId: "e1", ebayLineItemId: "l1", trackingNumber: null,
    });
    await expect(fulfillEbayOrder("o1")).rejects.toBeInstanceOf(TrackingConversionDisabledError);
    expectNothingCharged();
  });

  it("amazon convert-tracking route: 410 + Türkçe hata, ücret ve sipariş sorgusu yok", async () => {
    const res = (await convertTrackingRoute(req(), ctx)) as Response;
    expect(res.status).toBe(410);
    expect((await res.json()).error).toBe(DISABLED_MSG);
    expect(mocks.amazonOrderFindFirst).not.toHaveBeenCalled();
    expect(mocks.amazonOrderUpdateMany).not.toHaveBeenCalled();
    expectNothingCharged();
  });

  it("pay-tracking route: 410 + Türkçe hata, ücret yok", async () => {
    mocks.orderFindFirst.mockResolvedValue({ id: "o1", managedStatus: "awaiting_tracking_payment" });
    mocks.orderFindUnique.mockResolvedValue({
      id: "o1", userId: "u1", ebayOrderId: "e1", ebayLineItemId: "l1", trackingNumber: null,
    });
    const res = (await payTrackingRoute(req(), ctx)) as Response;
    expect(res.status).toBe(410);
    expect((await res.json()).error).toBe(DISABLED_MSG);
    expectNothingCharged();
  });

  it("fulfill route: 410 + Türkçe hata, ücret yok", async () => {
    mocks.orderFindFirst.mockResolvedValue({ id: "o1" });
    mocks.orderFindUnique.mockResolvedValue({
      id: "o1", userId: "u1", ebayOrderId: "e1", ebayLineItemId: "l1", trackingNumber: null,
    });
    const res = (await fulfillRoute(req(), ctx)) as Response;
    expect(res.status).toBe(410);
    expect((await res.json()).error).toBe(DISABLED_MSG);
    expectNothingCharged();
  });
});

describe("elle takip girişi hâlâ çalışır", () => {
  it("setOrderTracking numarayı kaydeder, ücret almaz", async () => {
    mocks.orderFindFirst.mockResolvedValue({ id: "o1", userId: "u1", ebayFulfillmentId: null, managedStatus: null });
    mocks.orderUpdate.mockResolvedValue({});
    const r = await setOrderTracking("o1", "u1", "9400 1000 0000 0000 0000 00", "usps");
    expect(r).toEqual({ trackingNumber: "9400100000000000000000", carrierCode: "usps" });
    expect(mocks.orderUpdate).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { trackingNumber: "9400100000000000000000", carrierCode: "usps" },
    });
    expectNothingCharged();
  });

  it("managed siparişte eBay'e gönderilmeyi bekliyor durumuna geçer", async () => {
    mocks.orderFindFirst.mockResolvedValue({ id: "o1", userId: "u1", ebayFulfillmentId: null, managedStatus: "awaiting_tracking_payment" });
    mocks.orderUpdate.mockResolvedValue({});
    await setOrderTracking("o1", "u1", "TBA123456789000", "Amazon");
    expect(mocks.orderUpdate).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { trackingNumber: "TBA123456789000", carrierCode: "amazon", managedStatus: "awaiting_ebay_push" },
    });
  });

  it("geçersiz numara / bilinmeyen kargo / yüklenmiş sipariş reddedilir", async () => {
    await expect(setOrderTracking("o1", "u1", "123", "usps")).rejects.toThrow("geçersiz");
    await expect(setOrderTracking("o1", "u1", "9400100000000000000000", "bilinmeyen")).rejects.toThrow("tanınmadı");
    mocks.orderFindFirst.mockResolvedValue({ id: "o1", userId: "u1", ebayFulfillmentId: "f1" });
    await expect(setOrderTracking("o1", "u1", "9400100000000000000000", "usps")).rejects.toThrow("zaten");
    expect(mocks.orderUpdate).not.toHaveBeenCalled();
  });
});
