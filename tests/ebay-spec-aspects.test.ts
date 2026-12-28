import { describe, expect, it } from "vitest";
import { parseEbayCopy, seedAspectsFromSpecs } from "@/lib/ebay/listing-copy";
import type { CategoryAspect } from "@/lib/ebay/taxonomy";

const aspect = (name: string, over: Record<string, unknown> = {}, values: string[] = []): CategoryAspect =>
  ({
    localizedAspectName: name,
    aspectConstraint: { aspectRequired: false, aspectUsage: "RECOMMENDED", aspectMode: "FREE_TEXT", itemToAspectCardinality: "SINGLE", ...over },
    aspectValues: values.map((localizedValue) => ({ localizedValue })),
  }) as unknown as CategoryAspect;

describe("seedAspectsFromSpecs: Amazon tablosundan özellik doldurma", () => {
  it("aynı adlı ve eş anlamlı satırları alır; MULTI değerleri böler", () => {
    const seed = seedAspectsFromSpecs(
      { Color: "Black", "Material Type": "Plastic", "Current Rating": "15 Amps", "Special Feature": "Foldable, Washable" },
      [aspect("Color"), aspect("Material"), aspect("Current Rating"), aspect("Features", { itemToAspectCardinality: "MULTI" }), aspect("Size")]
    );
    expect(seed).toEqual({ Color: ["Black"], Material: ["Plastic"], "Current Rating": ["15 Amps"], Features: ["Foldable", "Washable"] });
  });

  it("marka/MPN/UPC, yer tutucu, barkod, çok uzun ve riskli değer doldurulmaz", () => {
    const seed = seedAspectsFromSpecs(
      { Brand: "X", MPN: "1", UPC: "012345678905", Color: "N/A", Model: "012345678905", Size: "x".repeat(66), Style: "medical grade" },
      ["Brand", "MPN", "UPC", "Color", "Model", "Size", "Style"].map((n) => aspect(n))
    );
    expect(seed).toEqual({});
  });

  it("modelin değeri kazanır, boş bıraktığını tablo doldurur; izinli liste dışı değer yazılmaz", () => {
    const copy = parseEbayCopy(
      JSON.stringify({
        title: "Automotive Blade Fuse Assortment Kit for Car Truck",
        intro: "A complete fuse assortment for cars and trucks.",
        bullets: ["Fits most vehicles", "Clear storage case"],
        aspects: { Color: "Multicolor", "Current Rating": "" },
      }),
      {
        amazonTitle: "Fuse Kit",
        details: { brand: null, bullets: [], images: [], specs: { Color: "Red", "Current Rating": "15 Amps", Shape: "Blob" } },
        aspects: [aspect("Color"), aspect("Current Rating"), aspect("Shape", { aspectMode: "SELECTION_ONLY" }, ["Round", "Square"])],
        language: "en",
      }
    );
    expect(copy.aspects).toEqual({ Color: ["Multicolor"], "Current Rating": ["15 Amps"] });
  });
});
