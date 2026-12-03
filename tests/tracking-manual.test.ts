import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { findCarrier, isPlausibleTrackingNumber } from "@/lib/carriers";
import { convertTracking, isTrackingConversionEnabled, TrackingConversionDisabledError } from "@/lib/tracking";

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

describe("TrackCaptain kapalı", () => {
  it("API anahtarı olsa bile çevirme kapalı ve ücretsiz reddedilir", async () => {
    process.env.TRACKCAPTAIN_API_KEY = "test";
    expect(isTrackingConversionEnabled()).toBe(false);
    await expect(convertTracking("X")).rejects.toBeInstanceOf(TrackingConversionDisabledError);
    delete process.env.TRACKCAPTAIN_API_KEY;
  });
});
