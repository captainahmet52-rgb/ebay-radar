import { describe, expect, it, vi } from "vitest";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ebay/oauth", () => ({ getValidToken: async () => "tok" }));
vi.mock("@/lib/ebay/client", () => ({
  EbayClient: class {
    get = get;
  },
}));

import { getNewOrders } from "@/lib/ebay/fulfillment";

describe("totalMarketplaceFee", () => {
  it("0, negatif ya da yoksa bilinmiyor sayılır", async () => {
    const order = (value?: string) => ({ orderId: "E", ...(value === undefined ? {} : { totalMarketplaceFee: { value } }) });
    get.mockResolvedValue({ orders: [order("4.20"), order("0.0"), order("-1"), order()], total: 4 });
    const orders = await getNewOrders("a1", new Date());
    expect(orders.map((o) => o.marketplaceFee)).toEqual([4.2, undefined, undefined, undefined]);
  });
});

describe("getNewOrders filtresi", () => {
  it("eBay'in kabul ettiği değeri yollar, kısmen gönderilmiş siparişi eler", async () => {
    get.mockResolvedValue({
      orders: [
        { orderId: "yeni", orderFulfillmentStatus: "NOT_STARTED" },
        { orderId: "yarım", orderFulfillmentStatus: "IN_PROGRESS" },
      ],
    });
    const orders = await getNewOrders("a1");
    expect(get.mock.lastCall?.[1].filter).toBe("orderfulfillmentstatus:{NOT_STARTED|IN_PROGRESS}");
    expect(orders.map((o) => o.orderId)).toEqual(["yeni"]);
  });
});

describe("satış tutarı", () => {
  it("eBay'in topladığı vergi satışa sayılmaz; özet yoksa ücret matrahına düşer", async () => {
    get.mockResolvedValue({
      orders: [
        { orderId: "vergili", totalFeeBasisAmount: { value: "52.57" }, pricingSummary: { total: { value: "47.68" } } },
        { orderId: "özetsiz", totalFeeBasisAmount: { value: "30.00" } },
      ],
    });
    expect((await getNewOrders("a1")).map((o) => o.totalAmount)).toEqual(["47.68", "30.00"]);
  });
});
