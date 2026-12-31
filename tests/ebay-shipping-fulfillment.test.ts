import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: async () => "tok" }));

import { createShippingFulfillment } from "@/lib/ebay/fulfillment";

const path = "/sell/fulfillment/v1/order/order-1/shipping_fulfillment";
const trackingNumber = "AbC 123 456";
const payload = {
  lineItems: [{ lineItemId: "line-1" }],
  shippingCarrierCode: "USPS",
  trackingNumber,
};
const existing = (shipmentTrackingNumber: string, fulfillmentId = "fulfill-1") =>
  new Response(JSON.stringify({ fulfillments: [{ shipmentTrackingNumber, fulfillmentId }] }), { status: 200 });
const empty = (location?: string) => new Response(null, { status: 201, headers: location ? { Location: location } : {} });

afterEach(() => vi.unstubAllGlobals());

describe("createShippingFulfillment", () => {
  it("Location'dan id alır ve tek POST ile doğru payload gönderir", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ fulfillments: [] })))
      .mockResolvedValueOnce(empty("https://api.ebay.com/sell/fulfillment/v1/order/order-1/shipping_fulfillment/fulfill%2D1?x=1"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createShippingFulfillment("account", "order-1", trackingNumber, "USPS", "line-1")).resolves.toBe("fulfill-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain(path);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(payload);
  });

  it("eBay'de aynı takip varsa POST etmez", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(existing(" aBc123456 ", "already-1"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createShippingFulfillment("account", "order-1", trackingNumber, "USPS", "line-1")).resolves.toBe("already-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("Location yoksa ikinci lookup ile kabul edilmiş kaydı bulur", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ fulfillments: [] })))
      .mockResolvedValueOnce(empty())
      .mockResolvedValueOnce(existing(trackingNumber, "recovered-1"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createShippingFulfillment("account", "order-1", trackingNumber, "USPS", "line-1")).resolves.toBe("recovered-1");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("Location ve ikinci lookup sonucu yoksa hata verir", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ fulfillments: [] })))
      .mockResolvedValueOnce(empty())
      .mockResolvedValueOnce(new Response(JSON.stringify({ fulfillments: [] })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createShippingFulfillment("account", "order-1", trackingNumber, "USPS", "line-1")).rejects.toThrow("fulfillmentId dönmedi");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("farklı takip numarası varsa yenisini POST eder", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(existing("different-tracking"))
      .mockResolvedValueOnce(empty("https://api.ebay.com/fulfillment/new-id"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(createShippingFulfillment("account", "order-1", trackingNumber, "USPS", "line-1")).resolves.toBe("new-id");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(payload);
  });
});
