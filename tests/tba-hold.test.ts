import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  createShipping: vi.fn(),
}));
vi.mock("@/lib/extension-auth", () => ({ authenticateExtension: vi.fn(async () => "u1") }));
vi.mock("@/lib/orders/amazon-buyer", async () => {
  const { z } = await import("zod");
  return { Device: z.object({}), upsertDeviceBuyer: vi.fn() };
});
vi.mock("@/lib/orders/real-profit", () => ({ recomputeOrderProfit: vi.fn() }));
vi.mock("@/lib/delivery-photo/service", () => ({ photoTasksForUser: vi.fn(async () => []), recordPhotoMiss: vi.fn(), saveDeliveryPhoto: vi.fn() }));
vi.mock("@/lib/order-bot/lost-hunt", () => ({ recordHuntResult: vi.fn() }));
vi.mock("@/lib/admin-notify", () => ({ notifyInsufficientBalance: vi.fn(), notifyLowBalanceIfNeeded: vi.fn() }));
vi.mock("@/lib/customer-notify", () => ({ notifyCustomerLowBalance: vi.fn() }));
vi.mock("@/lib/ebay/fulfillment", () => ({ createShippingFulfillment: m.createShipping }));
vi.mock("@/lib/prisma", () => ({
  prisma: { order: { findFirst: m.findFirst, findUnique: m.findUnique, findMany: m.findMany, updateMany: m.updateMany, update: m.update } },
}));

import { POST as orderAction } from "@/app/api/extension/orders/[id]/route";
import { POST as scan } from "@/app/api/extension/scan/route";
import { isAmazonTbaNumber } from "@/lib/carriers";
import { deliverManagedTracking } from "@/lib/ebay/fulfill-order";

const TBA = "TBA312345678901";
const USPS = "9400111899223197428490";
const AMAZON_ID = "111-1111111-1111111";
const send = (trackingNumber: string, carrier: string) =>
  orderAction(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ action: "tracking", trackingNumber, carrier }) }), {
    params: Promise.resolve({ id: "o1" }),
  });

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.updateMany.mockResolvedValue({ count: 1 });
  m.findFirst.mockResolvedValue({ id: "o1" });
  m.createShipping.mockResolvedValue("f1");
});

describe("Amazon TBA kodu eBay'e kendiliğinden gitmez", () => {
  it("numara biçimi: boşluk/küçük harf fark etmez, diğer kargolar TBA sayılmaz", () => {
    expect(isAmazonTbaNumber(" tba 312345678901")).toBe(true);
    expect(isAmazonTbaNumber(USPS)).toBe(false);
    expect(isAmazonTbaNumber("")).toBe(false);
  });

  it("eklentiden TBA gelince kod saklanır, eBay'e yüklenmez", async () => {
    const res = await send(TBA, "Amazon");
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("Aquiline");
    expect(m.updateMany).toHaveBeenCalledWith({ where: { id: "o1", userId: "u1", trackingNumber: null }, data: { amazonTrackingNo: TBA } });
    expect(m.createShipping).not.toHaveBeenCalled();
  });

  it("USPS kodu eskisi gibi hemen eBay'e yüklenir", async () => {
    m.findUnique.mockResolvedValue({
      id: "o1", trackingNumber: USPS, carrierCode: "usps", ebayOrderId: "e1", ebayLineItemId: "l1", listing: { ebayAccount: { id: "a1" } },
    });
    const res = await send(USPS, "USPS");
    expect(res.status).toBe(200);
    expect(m.createShipping).toHaveBeenCalledWith("a1", "e1", USPS, "USPS", "l1");
  });

  it("yönetici TBA girerse sipariş Aquiline numarası bekler", async () => {
    m.findUnique.mockResolvedValue({ id: "o1", managedStatus: "awaiting_tracking_payment", amazonTrackingNo: TBA, trackingNumber: null });
    expect(await deliverManagedTracking("o1")).toBe("needs_conversion");
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.createShipping).not.toHaveBeenCalled();
  });

  it.each([
    [null, 1],
    [TBA, 0],
  ])("tarama: kayıtlı Amazon kodu %s ise açılacak takip sayfası %i", async (amazonTrackingNo, count) => {
    m.findMany
      .mockResolvedValueOnce([
        { id: "o1", createdAt: new Date(), amazonOrderId: AMAZON_ID, amazonTrackingNo, shipToName: "A B", shipToZip: "90001", listing: { product: { asin: "B000000001" } } },
      ])
      .mockResolvedValue([]);
    const orders = [{ amazonOrderId: AMAZON_ID, trackingUrls: ["https://www.amazon.com/progress-tracker/package/x"], asins: ["B000000001"] }];
    const res = await scan(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ orders }) }));
    expect((await res.json()).trackingTasks).toHaveLength(count);
  });
});
