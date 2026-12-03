import { describe, expect, it } from "vitest";
import { ORDER_BOT_FEE_USD, reserveFor, settle } from "@/lib/order-bot/pricing";

describe("order bot pricing", () => {
  it("charges a $1 service fee per order", () => {
    expect(ORDER_BOT_FEE_USD).toBe(1);
  });

  it("reserves price + 15% tax/shipping buffer + $1.50, plus the fee", () => {
    const r = reserveFor(20);
    expect(r).toEqual({ maxAmazonTotalUsd: 24.5, reserveUsd: 25.5 });
  });

  it("returns null when the Amazon price is unknown or invalid", () => {
    expect(reserveFor(null)).toBeNull();
    expect(reserveFor(undefined)).toBeNull();
    expect(reserveFor(0)).toBeNull();
    expect(reserveFor(Number.NaN)).toBeNull();
  });

  it("refunds the unused part of the reserve after the order is placed", () => {
    // reserve 25.50, Amazon total 21.37 → customer pays 22.37, gets 3.13 back
    expect(settle(25.5, 21.37)).toEqual({ finalChargeUsd: 22.37, refundUsd: 3.13 });
  });

  it("charges nothing extra when the total equals the cap", () => {
    expect(settle(25.5, 24.5)).toEqual({ finalChargeUsd: 25.5, refundUsd: 0 });
  });

  it("reports a negative refund when Amazon charged more than reserved", () => {
    expect(settle(25.5, 26)).toEqual({ finalChargeUsd: 27, refundUsd: -1.5 });
  });
});
