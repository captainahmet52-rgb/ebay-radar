import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
  findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn(),
  ensureProfile: vi.fn(), upsertOrder: vi.fn(), assignTracking: vi.fn(), uploadTrackingHtml: vi.fn(),
  userFindUnique: vi.fn(), userUpdate: vi.fn(), userUpdateMany: vi.fn(), creditCreate: vi.fn(),
  createShipping: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  const prisma = {
    order: { findFirst: m.findFirst, findMany: m.findMany, findUnique: m.findUnique, updateMany: m.updateMany, update: m.update },
    user: { findUnique: m.userFindUnique, update: m.userUpdate, updateMany: m.userUpdateMany },
    creditTransaction: { create: m.creditCreate },
    $transaction: (input: unknown) => typeof input === "function"
      ? (input as (tx: typeof prisma) => unknown)(prisma)
      : Promise.all(input as Promise<unknown>[]),
  };
  return { prisma };
});
vi.mock("@/lib/aquiline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/aquiline")>();
  return { ...actual, ensureProfile: m.ensureProfile, upsertOrder: m.upsertOrder, assignTracking: m.assignTracking, uploadTrackingHtml: m.uploadTrackingHtml };
});
vi.mock("@/lib/ebay/fulfillment", () => ({ createShippingFulfillment: m.createShipping }));
vi.mock("@/lib/admin-notify", () => ({ notifyInsufficientBalance: vi.fn(async () => undefined) }));
vi.mock("@/lib/customer-notify", () => ({ notifyCustomerLowBalance: vi.fn(async () => undefined) }));
vi.mock("@/lib/extension-auth", () => ({ authenticateExtension: vi.fn(async () => "u1") }));
vi.mock("@/lib/orders/real-profit", () => ({ recomputeOrderProfit: vi.fn() }));
vi.mock("@/lib/orders/amazon-buyer", async () => { const { z } = await import("zod"); return { Device: z.object({}), upsertDeviceBuyer: vi.fn() }; });
vi.mock("@/lib/delivery-photo/service", () => ({ photoTasksForUser: vi.fn(async () => []), recordPhotoMiss: vi.fn(), saveDeliveryPhoto: vi.fn() }));
vi.mock("@/lib/order-bot/lost-hunt", () => ({ recordHuntResult: vi.fn() }));

import { deliverViaAquiline } from "@/lib/ebay/aquiline-tracking";
import { POST as orderAction } from "@/app/api/extension/orders/[id]/route";
import { POST as scan } from "@/app/api/extension/scan/route";

const AMAZON = "111-1111111-1111111";
const TBA = "TBA12345678901";
const url = `https://www.amazon.com/progress-tracker/package/x?orderId=${AMAZON}`;
const page = { trackingUrl: url, html: "<html/>" };
const row = (extra: Record<string, unknown> = {}) => ({ id: "o1", userId: "u1", amazonOrderId: AMAZON, trackingNumber: null, ebayFulfillmentId: null, placedBy: "seller", fulfillmentStatus: "pending", shipToCity: "NY", shipToState: "NY", shipToZip: "10001", shipToCountry: "US", listing: { ebayAccount: { marketplace: "EBAY_US", ownAddress: null }, product: { asin: "B000000001" } }, ...extra });
const send = (body: unknown, id = "o1") => orderAction(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.stubEnv("AQUILINE_API_TOKEN", "test-id.test-gizli");
  Object.values(m).forEach((f) => f.mockReset());
  m.findFirst.mockResolvedValue(row());
  m.findUnique.mockResolvedValue({ id: "o1", trackingNumber: "AQUAA0849240326YQ", carrierCode: "aquiline", ebayFulfillmentId: null, fulfillmentStatus: "pending", ebayOrderId: "e1", ebayLineItemId: "l1", managedStatus: null, listing: { ebayAccount: { id: "a1" } } });
  m.userFindUnique.mockResolvedValue(null);
  m.updateMany.mockResolvedValue({ count: 1 });
  m.userUpdateMany.mockResolvedValue({ count: 1 });
  m.userUpdate.mockResolvedValue({});
  m.creditCreate.mockResolvedValue({});
  m.assignTracking.mockResolvedValue("AQUAA0849240326YQ");
  m.createShipping.mockResolvedValue("f1");
  m.uploadTrackingHtml.mockResolvedValue({ outcome: "ok", trackingUpdateStatus: "updated" });
});

describe("Aquiline teslimi", () => {
  it("Aquiline numarası eBay fulfillment'a gider ve satıcıdan 0.30 düşer", async () => {
    await deliverViaAquiline("o1", "u1", page);
    expect(m.userUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { creditBalanceUsd: { decrement: 0.3 } } }));
    expect(m.creditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ amountUsd: -0.3 }) }));
    expect(m.createShipping).toHaveBeenCalledWith("a1", "e1", "AQUAA0849240326YQ", "Aquiline", "l1");
  });
  it.each(["bot", "operator"]) ("%s siparişinde ücret alınmaz", async (placedBy) => {
    m.findFirst.mockResolvedValue(row({ placedBy }));
    await deliverViaAquiline("o1", "u1", page);
    expect(m.userUpdateMany).not.toHaveBeenCalled();
  });
  it("Aquiline adresine yalnız gereken alanları yollar", async () => {
    await deliverViaAquiline("o1", "u1", page);
    expect(m.assignTracking.mock.calls[0][2].shippingAddress).toEqual({ city: "NY", state: "NY", zip_code: "10001", country: "US" });
  });
  it("assign hatasında iade eder, kilidi temizler ve eBay'e gitmez", async () => {
    m.assignTracking.mockRejectedValue(new Error("assign"));
    await expect(deliverViaAquiline("o1", "u1", page)).rejects.toThrow("assign");
    expect(m.userUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: { creditBalanceUsd: { increment: 0.3 } } }));
    expect(m.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { aquilineClaimedAt: null } }));
    expect(m.createShipping).not.toHaveBeenCalled();
  });
  it("eBay push hatasında ücret iade etmez", async () => {
    m.createShipping.mockRejectedValue(new Error("ebay"));
    await expect(deliverViaAquiline("o1", "u1", page)).rejects.toThrow("ebay");
    expect(m.userUpdate).not.toHaveBeenCalled();
  });
  it("kilit alınamazsa ücret ve assign çağrılmaz", async () => {
    m.updateMany.mockResolvedValue({ count: 0 });
    await expect(deliverViaAquiline("o1", "u1", page)).rejects.toThrow();
    expect(m.userUpdateMany).not.toHaveBeenCalled(); expect(m.assignTracking).not.toHaveBeenCalled();
  });
  it("bakiye yetmezse assign çağrılmaz", async () => {
    m.userUpdateMany.mockResolvedValue({ count: 0 });
    const { InsufficientWalletError } = await import("@/lib/ebay/fulfill-order");
    await expect(deliverViaAquiline("o1", "u1", page)).rejects.toBeInstanceOf(InsufficientWalletError);
    expect(m.assignTracking).not.toHaveBeenCalled();
  });
  it.each([`https://www.amazon.com/progress-tracker/package/x?orderId=other`, `https://www.amazon.de/progress-tracker/package/x?orderId=${AMAZON}`])("güvensiz URL'yi ücret almadan reddeder: %s", async (trackingUrl) => {
    await expect(deliverViaAquiline("o1", "u1", { trackingUrl, html: "x" })).rejects.toThrow();
    expect(m.userUpdateMany).not.toHaveBeenCalled();
  });
  it("mevcut Aquiline takibinde tekrar ücret/assign yok", async () => {
    m.findFirst.mockResolvedValue(row({ trackingNumber: "AQUAA0849240326YQ", ebayFulfillmentId: "f1", carrierCode: "aquiline" }));
    await deliverViaAquiline("o1", "u1", page);
    expect(m.userUpdateMany).not.toHaveBeenCalled(); expect(m.assignTracking).not.toHaveBeenCalled();
  });
  it("başka taşıyıcı kodlu numaraya sayfa yüklemez", async () => {
    m.findFirst.mockResolvedValue(row({ trackingNumber: "9400111899223197428490", carrierCode: "usps", ebayFulfillmentId: "f1" }));
    await deliverViaAquiline("o1", "u1", page);
    expect(m.uploadTrackingHtml).not.toHaveBeenCalled();
  });
  it("HTML yükleme hatası teslimi bozmaz", async () => {
    m.uploadTrackingHtml.mockRejectedValue(new Error("html"));
    await expect(deliverViaAquiline("o1", "u1", page)).resolves.toMatchObject({ trackingNumber: "AQUAA0849240326YQ" });
  });
  it("numara kaydı yarışı kaybederse iade eder", async () => {
    m.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    await expect(deliverViaAquiline("o1", "u1", page)).rejects.toThrow("başka takip numarası");
    expect(m.userUpdate).toHaveBeenCalled();
  });
  it("iptal siparişe takip eklemez", async () => {
    m.findFirst.mockResolvedValue(row({ fulfillmentStatus: "cancelled" }));
    await expect(deliverViaAquiline("o1", "u1", page)).rejects.toThrow();
    expect(m.userUpdateMany).not.toHaveBeenCalled();
  });
});

describe("extension uçları", () => {
  it("token varken TBA ve HTML ile AQ numarası döner; yokken 409", async () => {
    const ok = await send({ action: "tracking", trackingNumber: TBA, carrier: "Amazon", trackingUrl: url, html: "<html/>" });
    expect(ok.status).toBe(200);
    vi.stubEnv("AQUILINE_API_TOKEN", "");
    const held = await send({ action: "tracking", trackingNumber: TBA, carrier: "Amazon", trackingUrl: url, html: "<html/>" });
    expect(held.status).toBe(409);
  });
  it("USPS mevcut yoldan gider, Aquiline çağrılmaz", async () => {
    m.findFirst.mockResolvedValue(row());
    m.findUnique.mockResolvedValue({ id: "o1", trackingNumber: "9400111899223197428490", carrierCode: "usps", ebayOrderId: "e1", ebayLineItemId: "l1", ebayFulfillmentId: null, fulfillmentStatus: "pending", managedStatus: null, listing: { ebayAccount: { id: "a1" } } });
    m.update.mockResolvedValue({});
    const res = await send({ action: "tracking", trackingNumber: "9400111899223197428490", carrier: "USPS" });
    expect(res.status).toBe(200); expect(m.createShipping).toHaveBeenCalledWith("a1", "e1", "9400111899223197428490", "USPS", "l1");
    expect(m.assignTracking).not.toHaveBeenCalled();
  });
  it("tracking_page Aquiline sipariş sayfasını yükler", async () => {
    m.findFirst.mockResolvedValue(row({ carrierCode: "aquiline", ebayFulfillmentId: "f1" }));
    const res = await send({ action: "tracking_page", ...page });
    expect(res.status).toBe(200); expect(m.uploadTrackingHtml).toHaveBeenCalled();
  });
  it("bakiye yetersizliği 402 ve needTopUp döndürür", async () => {
    m.userUpdateMany.mockResolvedValue({ count: 0 });
    const res = await send({ action: "tracking", trackingNumber: TBA, carrier: "Amazon", trackingUrl: url, html: "<html/>" });
    expect(res.status).toBe(402); expect((await res.json()).needTopUp).toBe(true);
  });
  it("scan Aquiline refreshTasks döndürür, taze sayfayı döndürmez; token yokken boş", async () => {
    m.findMany.mockImplementation(async (args: { where?: { carrierCode?: string } }) => args.where?.carrierCode === "aquiline" ? [{ id: "o1", amazonOrderId: AMAZON, ebayFulfillmentId: "f1", aquilineUploadedAt: null, deliveredAt: null }] : []);
    const body = { orders: [{ amazonOrderId: AMAZON, trackingUrls: [url] }] };
    const first = await scan(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
    expect((await first.json()).refreshTasks).toHaveLength(1);
    m.findMany.mockImplementation(async (args: { where?: { carrierCode?: string } }) => args.where?.carrierCode === "aquiline" ? [{ id: "o1", amazonOrderId: AMAZON, ebayFulfillmentId: "f1", aquilineUploadedAt: new Date(), deliveredAt: null }] : []);
    const fresh = await scan(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
    expect((await fresh.json()).refreshTasks).toHaveLength(0);
    vi.stubEnv("AQUILINE_API_TOKEN", "");
    const disabled = await scan(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) }));
    expect((await disabled.json()).refreshTasks).toEqual([]);
  });
});
