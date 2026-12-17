import { describe, expect, it } from "vitest";
import { ETSY_PLAN_LIST, etsyImageCount, etsyMonthlyPrice } from "@/lib/etsy/plans";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { etsyProductPrompt } from "@/lib/etsy/product-prompts";

describe("Etsy paketleri ve katalog promptları", () => {
  it("keeps the approved store prices, quotas and image add-on together", () => {
    expect(ETSY_PLAN_LIST.map(({ name, priceUsd, productLimit, intervalHours }) =>
      [name, priceUsd, productLimit, intervalHours])).toEqual([
      ["Atölye", 49.9, 60, 12],
      ["Vitrin", 69.9, 120, 6],
      ["Zirve", 99.9, 180, 4],
      ["Fabrika", 159.9, 360, 2],
    ]);
    expect(etsyImageCount(false)).toBe(5);
    expect(etsyImageCount(true)).toBe(10);
    expect(etsyMonthlyPrice("vitrin", true)).toBe(89.9);
  });

  it("requires a distinct production prompt for every physical catalog product", () => {
    const physical = ETSY_CATALOG.filter((category) => category.name !== "Digital");
    for (const category of physical) {
      for (const subCategory of category.subCategories) {
        const prompt = etsyProductPrompt(category.name, subCategory);
        expect(prompt.subject.length).toBeGreaterThan(10);
        expect(prompt.detail.length).toBeGreaterThan(30);
        expect(prompt.seo).toContain(",");
      }
    }
    expect(() => etsyProductPrompt("Digital", "Crochet Bag Pattern PDF")).toThrow();
  });
});
