import { describe, expect, it } from "vitest";
import {
  ETSY_CUSTOM_CATEGORY,
  ETSY_CUSTOM_SUBCATEGORY,
  isValidCatalogPair,
} from "@/lib/etsy-catalog";

describe("Etsy Kendi Ürünlerim mağazası", () => {
  it("özel fotoğraf üretim çiftini kabul eder", () => {
    expect(isValidCatalogPair(ETSY_CUSTOM_CATEGORY, ETSY_CUSTOM_SUBCATEGORY)).toBe(true);
    expect(isValidCatalogPair(ETSY_CUSTOM_CATEGORY, "Amigurumi")).toBe(false);
  });
});
