import { describe, expect, it } from "vitest";
import { deliveryDaysFromResult, parseDeliveryDays } from "@/lib/scanner/delivery-days";

describe("parseDeliveryDays", () => {
  const scan = new Date("2026-12-27T18:00:00Z");
  it.each([
    ["FREE delivery Thursday, December 31 on orders shipped by Amazon over $35", 4],
    ["FREE delivery Wednesday, January 6. Details", 10],
    ["FREE delivery Tuesday, December 29. Order within 47 mins. Details", 2],
    ["FREE delivery January 5 - 12", 16],
    ["FREE delivery January 5 - 8", 12],
    ["FREE delivery December 30 - January 4. Details", 8],
    ["$6.99 delivery January 5 - 8. Details", 12],
    ["$5 delivery Monday, January 4.", 8],
    ["Delivery Friday, January 1. Order within 5 hrs 10 mins", 5],
    ["FREE delivery Monday, 5 January", 9],
    ["5 - 8 January", 12],
    ["Tomorrow", 1], ["Today", 0], ["Overnight", 1],
  ])("%s", (text, expected) => expect(parseDeliveryDays(text, scan)).toBe(expected));
  it("tarih yoksa veya aralık dışındaysa null döndürür", () => {
    expect(parseDeliveryDays("Ships over $35 within 47 mins", scan)).toBeNull();
    expect(parseDeliveryDays("FREE delivery January 1", new Date("2026-01-01T00:00:00Z"))).toBe(0);
    expect(parseDeliveryDays("FREE delivery December 31", new Date("2026-12-01T00:00:00Z"))).toBe(30);
  });
  it("tarih varsa Tomorrow yerine tarihi kullanır", () => {
    expect(parseDeliveryDays("Tomorrow, delivery January 5 - 8", scan)).toBe(12);
  });
  it("sonuçtan teslim gününü güvenli biçimde ayırır", () => {
    const base = { page_ok: true, buybox_present: true, delivery_text: "January 5 - 8" };
    expect(deliveryDaysFromResult(base, "B0TEST0001", scan)).toBe(12);
    expect(deliveryDaysFromResult({ ...base, delivery_text: "Tomorrow" }, "B0TEST0001", scan)).toBe(1);
    expect(deliveryDaysFromResult({ ...base, delivery_text: "unknown" }, "B0TEST0001", scan)).toBeNull();
    for (const bad of [
      { ...base, page_ok: false }, { ...base, notFound: true }, { ...base, buybox_present: false },
      { ...base, redirected: true }, { ...base, final_asin: "B0OTHER001" }, null,
    ]) expect(deliveryDaysFromResult(bad, "B0TEST0001", scan)).toBeUndefined();
  });
});
