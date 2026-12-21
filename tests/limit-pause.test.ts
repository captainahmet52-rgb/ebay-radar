import { describe, expect, it } from "vitest";
import { formatPauseDate, isEbayAmountLimitError, isLimitPaused, limitPauseReason, nextMonthStartUtc } from "@/lib/ebay/limit-pause";

describe("limit-pause", () => {
  it("bir sonraki ayın 1'i 00:00 UTC", () => {
    expect(nextMonthStartUtc(new Date("2026-12-21T10:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(nextMonthStartUtc(new Date("2027-01-31T23:59:00Z")).toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });

  it("tarih geçince duraklatma biter", () => {
    const until = new Date("2027-01-01T00:00:00Z");
    expect(isLimitPaused(until, new Date("2026-12-31T23:59:59Z"))).toBe(true);
    expect(isLimitPaused(until, new Date("2027-01-01T00:00:00Z"))).toBe(false);
    expect(isLimitPaused(null)).toBe(false);
  });

  it("sebep metni Türkçe tarih içerir", () => {
    const until = new Date("2027-01-01T00:00:00Z");
    expect(formatPauseDate(until)).toBe("1 Ocak 2027");
    expect(limitPauseReason(until)).toBe("eBay aylık satış tutarı limiti doldu, 1 Ocak 2027 tarihinde devam eder");
  });

  it("yalnız 25002 tutar limiti hatasını tanır", () => {
    const e25002 = new Error('x {"errorId":25002,"message":"This listing would cause you to exceed the amount you can list."}');
    expect(isEbayAmountLimitError(e25002)).toBe(true);
    expect(isEbayAmountLimitError(new Error('{"errorId":25019,"message":"Cannot revise"}'))).toBe(false);
    expect(isEbayAmountLimitError(new Error("boom"))).toBe(false);
  });
});
