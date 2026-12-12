import { describe, expect, it } from "vitest";
import {
  DISABLED_MARKETPLACES,
  EBAY_MARKETPLACES,
  MARKETPLACE_DISABLED_MESSAGE,
  isMarketplaceDisabled,
} from "@/lib/ebay-markets";

describe("kapalı pazarlar (Avrupa/DE)", () => {
  it("EBAY_DE kapalı, mesaj Türkçe", () => {
    expect(DISABLED_MARKETPLACES).toContain("EBAY_DE");
    expect(isMarketplaceDisabled("EBAY_DE")).toBe(true);
    expect(MARKETPLACE_DISABLED_MESSAGE).toBe("Avrupa (Almanya) şimdilik kapalı");
  });

  it("US / UK / AU açık kalır", () => {
    for (const m of ["EBAY_US", "EBAY_GB", "EBAY_AU"]) expect(isMarketplaceDisabled(m)).toBe(false);
  });

  it("boş / bilinmeyen değer kapalı sayılmaz", () => {
    expect(isMarketplaceDisabled(null)).toBe(false);
    expect(isMarketplaceDisabled(undefined)).toBe(false);
    expect(isMarketplaceDisabled("")).toBe(false);
    expect(isMarketplaceDisabled("EBAY_XX")).toBe(false);
  });

  it("DE kod yolu silinmedi (pazar tanımı duruyor)", () => {
    expect(EBAY_MARKETPLACES.EBAY_DE).toBeDefined();
  });
});
