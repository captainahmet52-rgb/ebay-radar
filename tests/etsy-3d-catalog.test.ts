import { describe, expect, it } from "vitest";
import { ETSY_3D_PRODUCTS } from "@/lib/etsy/3d-products";
import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";
import { ETSY_CATALOG } from "@/lib/etsy-catalog";
import { parseListflow3dCsv } from "../scripts/import-etsy-3d-references";
import { etsy3dImagePrompts } from "@/lib/etsy/3d-image-prompts";
import { etsy3dProductionPrompts } from "@/lib/etsy/3d-image-prompts";
import { resolveEtsyImagePrompts, suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { EtsyImagePromptsSchema } from "@/lib/schemas/etsy-image-prompts";

describe("Etsy 3D catalog", () => {
  it("contains exactly 130 distinct products in the requested order", () => {
    expect(ETSY_3D_PRODUCTS).toHaveLength(130);
    expect(new Set(ETSY_3D_PRODUCTS).size).toBe(130);
    expect(ETSY_3D_PRODUCTS[0]).toBe("Kalemlik");
    expect(ETSY_3D_PRODUCTS.at(-1)).toBe("3D Set Paketi");
    expect(ETSY_CATALOG.find((item) => item.name === "3D")?.subCategories).toEqual(ETSY_3D_PRODUCTS);
  });

  it("has a distinct subject, reference instruction and SEO terms for every product", () => {
    expect(Object.keys(ETSY_3D_PRODUCT_PROMPTS)).toEqual([...ETSY_3D_PRODUCTS]);
    const subjects = Object.values(ETSY_3D_PRODUCT_PROMPTS).map((prompt) => prompt.subject);
    expect(new Set(subjects).size).toBe(130);
    for (const product of ETSY_3D_PRODUCTS) {
      const prompt = ETSY_3D_PRODUCT_PROMPTS[product];
      expect(prompt.detail).toContain("approved product type");
      expect(prompt.detail).toContain("original decorative silhouette");
      expect(prompt.seo.length).toBeGreaterThan(8);
    }
    expect(ETSY_3D_PRODUCT_PROMPTS["3D 4'lü bardak altlığı"].detail).toContain("exactly 4");
    expect(ETSY_3D_PRODUCT_PROMPTS["Bitki etiketi (5'li)"].detail).toContain("exactly 5");
  });

  it("preserves commas inside Listflow CDN image links", () => {
    const csv = ["No,Ürün Adı,Doğrudan Görsel URL'si", ...ETSY_3D_PRODUCTS.map((name, index) =>
      `${index + 1},${name},https://cdn.listflow.pro/cdn-cgi/image/format=webp,width=300/asset-${index + 1}.jpg`
    )].join("\n");
    const parsed = parseListflow3dCsv(csv);
    expect(parsed).toHaveLength(130);
    expect(parsed[81].url.href).toContain("format=webp,width=300");
    expect(parsed[129].name).toBe("3D Set Paketi");
  });

  it("produces five unique reference-grounded image prompts for each product", () => {
    for (const name of ETSY_3D_PRODUCTS) {
      const prompts = etsy3dImagePrompts(name, 5);
      expect(prompts).toHaveLength(5);
      expect(new Set(prompts).size).toBe(5);
      for (const prompt of prompts) {
        expect(prompt).toContain(ETSY_3D_PRODUCT_PROMPTS[name].subject);
        expect(prompt).toContain("EXACT");
      }
    }
    expect(etsy3dImagePrompts("3D 4'lü bardak altlığı", 10)).toHaveLength(10);
    expect(() => etsy3dImagePrompts("Olmayan ürün", 5)).toThrow();
  });

  it("suggests five distinct prompts for every physical Etsy product and ten for the add-on", () => {
    for (const category of ETSY_CATALOG.filter((item) => item.name !== "Digital")) {
      for (const name of category.subCategories) {
        const five = suggestEtsyImagePrompts(category.name, name, 5);
        const ten = suggestEtsyImagePrompts(category.name, name, 10);
        expect(five).toHaveLength(5);
        expect(ten).toHaveLength(10);
        expect(new Set(ten).size).toBe(10);
        expect(ten.every((prompt) => prompt.length > 12)).toBe(true);
      }
    }
  });

  it("validates custom prompts and keeps the 3D reference rule in generated jobs", () => {
    const custom = Array.from({ length: 10 }, (_, index) => `My own camera direction ${index + 1}`);
    expect(EtsyImagePromptsSchema.safeParse({ prompts: custom.slice(0, 5) }).success).toBe(true);
    expect(EtsyImagePromptsSchema.safeParse({ prompts: custom }).success).toBe(true);
    expect(EtsyImagePromptsSchema.safeParse({ prompts: Array(5).fill(custom[0]) }).success).toBe(false);
    const jobs = etsy3dProductionPrompts("Kalemlik", custom, 10);
    expect(jobs).toHaveLength(10);
    expect(jobs[0]).toContain(custom[0]);
    expect(jobs[0]).toContain("Create reserved idea as original simple design");
    expect(jobs[0]).not.toContain("Keep its shape, part count, openings, colors");
    expect(jobs[1]).toContain("Use first generated image as sole reference for EXACT");
    expect(() => etsy3dProductionPrompts("Kalemlik", custom.slice(0, 5), 10)).toThrow();
  });

  it("automatically completes ten images when a customer writes no prompts or only five", () => {
    const category = "Crochet";
    const product = "Amigurumi";
    const defaults = suggestEtsyImagePrompts(category, product, 10);
    expect(resolveEtsyImagePrompts(category, product, [], 10)).toEqual(defaults);
    const custom = Array.from({ length: 5 }, (_, index) => `Custom customer scene number ${index + 1}`);
    expect(resolveEtsyImagePrompts(category, product, custom, 10)).toEqual([...custom, ...defaults.slice(5)]);
    expect(resolveEtsyImagePrompts(category, product, custom, 5)).toEqual(custom);
    const collision = [defaults[5], ...custom.slice(1)];
    expect(new Set(resolveEtsyImagePrompts(category, product, collision, 10)).size).toBe(10);
  });
});
