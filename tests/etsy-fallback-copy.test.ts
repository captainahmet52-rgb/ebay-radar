import { describe, expect, it } from "vitest";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { fallbackEtsyConcept } from "@/lib/etsy/fallback-copy";
import { parseEtsyCopy } from "@/lib/etsy/photo-core";

describe("Etsy catalog copy fallback", () => {
  it.each(ETSY_CATALOG.filter((category) => category.name !== "Digital").flatMap((category) =>
    category.subCategories.map((subCategory) => [category.name, subCategory] as const)
  ))("creates valid physical copy for %s / %s", (category, subCategory) => {
    const concept = fallbackEtsyConcept(category, subCategory, "sample-run-123");
    expect(concept.subject.length).toBeGreaterThan(5);
    expect(concept.details.length).toBeGreaterThan(20);
    const copy = parseEtsyCopy(JSON.stringify(concept.copy));
    expect(copy.tags).toHaveLength(13);
    expect(copy.title.length).toBeLessThanOrEqual(140);
  });

  it("does not generate unsupported digital products", () => {
    expect(() => fallbackEtsyConcept("Digital", "Crochet Bag Pattern PDF", "sample")).toThrow();
  });

  it("keeps the four-piece brooch title concise", () => {
    const title = fallbackEtsyConcept("Punch Needle", "Broş", "sample").copy.title;
    expect(title).toContain("brooches | Set of 4");
    expect(title).not.toContain("brooch set Set of 4");
  });

  it("keeps product-specific brooch terms in fallback SEO tags", () => {
    const tags = fallbackEtsyConcept("Punch Needle", "Broş", "sample").copy.tags;
    expect(tags).toContain("punch needle brooch");
    expect(tags).toContain("embroidered pins");
  });

  it("avoids previous catalog titles across repeated production", () => {
    const previous: string[] = [];
    for (let index = 0; index < 40; index++) {
      const concept = fallbackEtsyConcept("Punch Needle", "Broş", `run-${index}`, previous);
      expect(previous).not.toContain(concept.copy.title);
      previous.unshift(concept.copy.title);
    }
  });
});
