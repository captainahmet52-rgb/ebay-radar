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

import { decideCharge, limitForPrice } from "@/lib/order-bot/pricing";

describe("auto order v2 charge decision", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);

  it("limit is price + 15% + 1.50", () => {
    expect(limitForPrice(20)).toBe(24.5);
  });

  it("charges the real total + fee when within the limit", () => {
    const d = decideCharge({ totalLocal: 22.1, knownPriceLocal: 20, lastCheckedAt: hoursAgo(1), usdPerLocal: 1, now });
    expect(d).toMatchObject({ action: "charge", chargeUsd: 23.1, absorbedUsd: 0, rule: "within_limit" });
  });

  it("escalates to Kaptan when the total is more than 30% over the limit", () => {
    const d = decideCharge({ totalLocal: 32, knownPriceLocal: 20, lastCheckedAt: hoursAgo(1), usdPerLocal: 1, now });
    expect(d.action).toBe("escalate");
  });

  it("we pay the difference when the product was not checked for over 24h", () => {
    const d = decideCharge({ totalLocal: 27, knownPriceLocal: 20, lastCheckedAt: hoursAgo(30), usdPerLocal: 1, now });
    expect(d).toMatchObject({ action: "charge", chargeUsd: 25.5, absorbedUsd: 2.5, rule: "stale_check_we_pay" });
  });

  it("treats a never-checked product as stale", () => {
    const d = decideCharge({ totalLocal: 27, knownPriceLocal: 20, lastCheckedAt: null, usdPerLocal: 1, now });
    expect(d).toMatchObject({ rule: "stale_check_we_pay" });
  });

  it("customer pays the new price when the product was checked recently", () => {
    const d = decideCharge({ totalLocal: 27, knownPriceLocal: 20, lastCheckedAt: hoursAgo(5), usdPerLocal: 1, now });
    expect(d).toMatchObject({ action: "charge", chargeUsd: 28, absorbedUsd: 0, rule: "fresh_price_rise" });
  });

  it("converts UK totals to USD", () => {
    const d = decideCharge({ totalLocal: 20, knownPriceLocal: 20, lastCheckedAt: hoursAgo(1), usdPerLocal: 1.25, now });
    expect(d).toMatchObject({ action: "charge", totalUsd: 25, chargeUsd: 26 });
  });
});

describe("Kaptan manual placement over the 30% cap", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  it("does not escalate and applies the 24h rule", () => {
    const stale = decideCharge({ totalLocal: 40, knownPriceLocal: 20, lastCheckedAt: null, usdPerLocal: 1, now }, { allowOverCap: true });
    expect(stale).toMatchObject({ action: "charge", chargeUsd: 25.5, absorbedUsd: 15.5 });
    const fresh = decideCharge(
      { totalLocal: 40, knownPriceLocal: 20, lastCheckedAt: new Date(now.getTime() - 3600_000), usdPerLocal: 1, now },
      { allowOverCap: true }
    );
    expect(fresh).toMatchObject({ action: "charge", chargeUsd: 41, absorbedUsd: 0 });
  });
});
