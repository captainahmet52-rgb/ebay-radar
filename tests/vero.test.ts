import { describe, expect, it } from "vitest";
import { AMAZON_OWN_BRAND_PHRASES, BUILTIN_VERO_BRANDS, checkVeroRisk } from "@/lib/ebay/vero";

const check = (title: string, brand: string | null = null) => checkVeroRisk({ brand, title }, BUILTIN_VERO_BRANDS);

describe("VeRO: Amazon'un kendi markaları", () => {
  it("her Amazon private-label ifadesi başlıkta engellenir", () => {
    for (const p of AMAZON_OWN_BRAND_PHRASES) {
      expect(check(`${p} Storage Cubes, 6-Pack`).blocked).toBe(true);
    }
    expect(check("Amazon Basics Collapsible Fabric Storage Cubes Organizer").blocked).toBe(true);
    expect(check("Solimo Dish Soap, 4 Count").blocked).toBe(true);
  });

  it("marka alanı 'Amazon' engellenir; 'for Amazon Echo' başlığı marka XYZ iken engellenmez", () => {
    expect(check("Desk Lamp", "Amazon").blocked).toBe(true);
    expect(check("Echo Dot stand compatible with Amazon Echo", "XYZ").blocked).toBe(false);
  });
});

describe("VeRO: giyim markaları", () => {
  it("Dickies ve Hanes başlıkta engellenir", () => {
    expect(check("Dickies Men's Dri-Tech Original Crew Socks").blocked).toBe(true);
    expect(check("Hanes Men's Undershirt Packs").blocked).toBe(true);
  });

  it("Levi's / Levis / Levi Strauss başlıkta engellenir", () => {
    expect(check("Levi's Men's 501 Original Fit Jeans").blocked).toBe(true);
    expect(check("Levis 511 Slim Jeans").blocked).toBe(true);
    expect(check("Jeans by Levi Strauss & Co.").blocked).toBe(true);
  });

  it("ortak kelimeli markalar (Champion) yalnız marka alanıyla engellenir", () => {
    expect(check("Champion Juicer Replacement Part").blocked).toBe(false);
    expect(check("Cotton Hoodie", "Champion").blocked).toBe(true);
    expect(check("Cotton Hoodie", "Columbia").blocked).toBe(true);
    expect(check("Columbia River Landscape Puzzle").blocked).toBe(false);
  });
});
