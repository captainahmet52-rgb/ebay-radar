import { describe, expect, it } from "vitest";
import { marketCurrency, orderCost } from "@/lib/orders/order-cost";

describe("sipariş maliyeti", () => {
  it("elle/taranan tutar gerçek ve pazar parasında", () => {
    expect(orderCost({ amazonPaidTotal: 10, sourceCostUsd: 12, placedBy: "bot" }, "GBP"))
      .toEqual({ value: 10, real: true, currency: "GBP" });
  });
  it("bot siparişinde kaynak maliyet + hizmet bedeli, USD", () => {
    const bot = { placedBy: "bot", sourceCostUsd: 12, markupUsd: 2, autoOrderStatus: "placed", amazonPriceAtSale: 9 };
    expect(orderCost(bot, "GBP")).toEqual({ value: 14, real: true, currency: "USD" });
    expect(orderCost({ ...bot, placedBy: null }, "GBP")).toEqual({ value: 9, real: false, currency: "GBP" });
  });
  it("para birimi Amazon pazarından, yoksa eBay pazarından", () => {
    expect(marketCurrency("UK", "EBAY_US")).toBe("GBP");
    expect(marketCurrency(null, "EBAY_DE")).toBe("EUR");
  });
});
