import { describe, expect, it, vi } from "vitest";

const { convertCurrency } = vi.hoisted(() => ({ convertCurrency: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/exchange-rate", () => ({ convertCurrency }));

import { hasAnyEtsyCatalogPrice, hasEtsyCatalogPrice } from "@/lib/etsy/catalog-availability";
import { eligibleTypesWhere, etsySalePrice } from "@/lib/etsy/eligible-types";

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

  it("TL mağazada yalnız dolar fiyatı olan ürün de seçilir ve kurla satılır", async () => {
    convertCurrency.mockResolvedValue(1234.56);
    expect(hasEtsyCatalogPrice({ priceTry: null, priceUsd: 29 }, "TRY")).toBe(true);
    expect(eligibleTypesWhere({ category: "3D", currency: "TRY" }).OR).toEqual([{ priceTry: { gt: 0 } }, { priceUsd: { gt: 0 } }]);
    expect(await etsySalePrice({ priceTry: null, priceUsd: 29 }, "TRY")).toBe(1235);
    expect(convertCurrency).toHaveBeenCalledWith(29, "USD", "TRY");
    expect(await etsySalePrice({ priceTry: 300, priceUsd: 29 }, "TRY")).toBe(300);
    expect(await etsySalePrice({ priceTry: 300, priceUsd: 29 }, "USD")).toBe(29);
    expect(await etsySalePrice({ priceTry: 300, priceUsd: null }, "USD")).toBeNull();
    expect(convertCurrency).toHaveBeenCalledTimes(1);
  });
});
