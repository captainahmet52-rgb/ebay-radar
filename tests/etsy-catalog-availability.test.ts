import { describe, expect, it } from "vitest";
import { hasAnyEtsyCatalogPrice, hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";

describe("Etsy katalog fiyatı uygunluğu", () => {
  it("fiyatı olmayan veya geçersiz ürünleri pasif tutar", () => {
    expect(hasAnyEtsyCatalogPrice(null)).toBe(false);
    expect(hasAnyEtsyCatalogPrice({ priceTry: null, priceUsd: null })).toBe(false);
    expect(hasAnyEtsyCatalogPrice({ priceTry: 0, priceUsd: null })).toBe(false);
    expect(hasEtsyCatalogPrice({ priceTry: 100, priceUsd: null }, "USD")).toBe(false);
    expect(hasEtsyCatalogPrice({ priceTry: 100, priceUsd: null }, "EUR")).toBe(false);
  });

  it("yalnız fiyatı girilmiş para biriminde seçime izin verir", () => {
    const pricing = { priceTry: 100, priceUsd: null };
    expect(hasAnyEtsyCatalogPrice(pricing)).toBe(true);
    expect(hasEtsyCatalogPrice(pricing, "TRY")).toBe(true);
    expect(hasEtsyCatalogPrice(pricing, "USD")).toBe(false);
    expect(hasEtsyCatalogPrice({ priceTry: null, priceUsd: 29 }, "USD")).toBe(true);
  });
});
