import { describe, expect, it } from "vitest";
import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { ETSY_PRODUCT_PROMPTS } from "@/lib/etsy/product-prompts";
import { fallbackEtsyConcept } from "@/lib/etsy/fallback-copy";
import { COMPLEX_DESIGN_TERMS } from "@/lib/etsy/produce-product";
import { radarKeyword } from "@/lib/etsy/radar-keywords";

describe("complete Etsy production catalog", () => {
  const entries = ETSY_CATALOG.flatMap(({ name, subCategories }) => name === "Digital" || name === ETSY_CUSTOM_CATEGORY
    ? [] : subCategories.map((subCategory) => ({ category: name, subCategory })));

  it("has one prompt for each catalog item, without extra prompts", () => {
    expect(entries.every(({ category, subCategory }) => Boolean(ETSY_PRODUCT_PROMPTS[category]?.[subCategory]))).toBe(true);
    expect(Object.entries(ETSY_PRODUCT_PROMPTS).flatMap(([category, prompts]) => Object.keys(prompts).map((subCategory) => `${category}:${subCategory}`)).sort())
      .toEqual(entries.map(({ category, subCategory }) => `${category}:${subCategory}`).sort());
  });

  it("uses unique ASCII SEO phrases", () => {
    const seoEntries = entries.filter(({ category }) => category !== "3D");
    const phrases = seoEntries.map(({ category, subCategory }) => ETSY_PRODUCT_PROMPTS[category][subCategory].seo.split(",", 1)[0].trim());
    expect(new Set(phrases).size, seoEntries.map(({ category, subCategory }, index) => `${category} / ${subCategory}: ${phrases[index]}`).join("; "))
      .toBe(phrases.length);
    for (const { category, subCategory } of seoEntries) {
      const phrase = ETSY_PRODUCT_PROMPTS[category][subCategory].seo.split(",", 1)[0].trim();
      expect(phrase, `${category} / ${subCategory}: ${phrase}`).toMatch(/^[A-Za-z0-9 ]{2,80}$/);
    }
  });

  it("keeps radar keywords unique across all catalog products", () => {
    const keywords = entries.map(({ category, subCategory }) => radarKeyword(category, subCategory));
    expect(keywords.every(Boolean)).toBe(true);
    expect(new Set(keywords).size).toBe(keywords.length);
  });

  it("keeps user-owned products outside the catalog", () => {
    expect(ETSY_CATALOG.some(({ name }) => name === ETSY_CUSTOM_CATEGORY)).toBe(false);
  });

  it("creates bounded fallback copy without complex design terms", () => {
    for (const { category, subCategory } of entries) {
      const result = fallbackEtsyConcept(category, subCategory, `${category}-${subCategory}`);
      expect(result.copy.title.length).toBeLessThanOrEqual(140);
      expect(result.copy.tags).toHaveLength(13);
      expect(result.copy.tags.every((tag) => tag.length <= 20)).toBe(true);
      if (category !== "3D") {
        const content = `${ETSY_PRODUCT_PROMPTS[category][subCategory].subject} ${ETSY_PRODUCT_PROMPTS[category][subCategory].detail}`.toLowerCase();
        expect(COMPLEX_DESIGN_TERMS.test(content), `${category} / ${subCategory}`).toBe(false);
      }
    }
  });
});
