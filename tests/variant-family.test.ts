import { describe, expect, it } from "vitest";
import { variantFamilyKey } from "@/lib/ebay/variant-family";

const CUBE_VARIANTS = [
  'Amazon Basics Collapsible Fabric Storage Cubes Organizer with Handles, Sturdy Storage Bins for Organization, 10.5" x 10.5" x 11", Beige, 6-Pack',
  "Amazon Basics Collapsible Fabric Storage Cube Bins Organizer with Handles for Organizing, Sturdy, Gray, 13 x 13 x 13 inch, 6-Pack",
  'Amazon Basics Collapsible Fabric Storage Bins Organizer with Handles, Sturdy, Foldable, 10.5" x 10.5" x 11", Black, 6-Pack',
];

describe("variantFamilyKey", () => {
  it("aynı ürünün renk/ölçü/adet varyantları aynı anahtarı verir (Amazon Basics küp)", () => {
    const keys = CUBE_VARIANTS.map(variantFamilyKey);
    expect(keys[0]).not.toBeNull();
    expect(new Set(keys).size).toBe(1);
  });

  it("Lifewit saklama kutusu 6'lı ve 3'lü 90L aynı aile", () => {
    const a = variantFamilyKey("Lifewit 6 Pack Clothes Storage Bins with Lids, Foldable Closet Organizer, Beige");
    const b = variantFamilyKey("Lifewit 3 Pack 90L Clothes Storage Bins with Lids, Foldable Closet Organizer, Gray");
    expect(a).not.toBeNull();
    expect(a).toBe(b);
  });

  it("farklı ürünler (aynı marka) farklı anahtar alır", () => {
    const shoe = variantFamilyKey("Simple Houseware 24 Pockets Clear Over the Door Shoe Organizer, Black");
    const cube = variantFamilyKey("Simple Houseware 11-Inch Foldable Cube Storage Bins, Gray, 6-Pack");
    expect(shoe).not.toBeNull();
    expect(cube).not.toBeNull();
    expect(shoe).not.toBe(cube);
  });

  it("null / boş / çok kısa başlık → null (asla tekilleştirilmez)", () => {
    expect(variantFamilyKey(null)).toBeNull();
    expect(variantFamilyKey("")).toBeNull();
    expect(variantFamilyKey("Black 6-Pack")).toBeNull();
    expect(variantFamilyKey("Lamp, Black, 10 inch")).toBeNull();
  });

  it("anahtar küçük harf, tekilleştirilmiş ve noktalamasızdır", () => {
    expect(variantFamilyKey("Portable Neck Fans, Rechargeable (Black)")).toBe("portable neck fan rechargeable");
  });
});
