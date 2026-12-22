import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { buildFirstImagePrompt } from "@/lib/etsy/produce-product";
import { ETSY_3D_PRINT_RULES, ETSY_PLA_SURFACE_RULES, ETSY_REAL_PHOTO_RULES } from "@/lib/etsy/manufacturing-guidance";
import { PROMPT_MAX } from "@/lib/sharkapi";
import { etsy3dImagePrompts } from "@/lib/etsy/3d-image-prompts";
import { ETSY_3D_PRODUCT_PROMPTS } from "@/lib/etsy/3d-product-prompts";
import { EtsyImagePromptsSchema } from "@/lib/schemas/etsy-image-prompts";

const longIdea = { subject: "S".repeat(100) + "-SUBJ", details: "d".repeat(300) };
const build = (category: string, imageDirection: string, idea = longIdea) =>
  buildFirstImagePrompt({ category, imageCount: 10, shape: "a pencil holder", idea, imageDirection });

describe("Etsy görsel kuralları", () => {
  it("SharkAPI sınırı 4000", () => expect(PROMPT_MAX).toBe(4000));

  it("3D: sınırı aşmaz, ürün fikri kalır, baskı kuralı en sonda", () => {
    const p = build("3D", "x".repeat(1000));
    expect(p.length).toBeLessThanOrEqual(PROMPT_MAX);
    expect(p.endsWith(ETSY_3D_PRINT_RULES)).toBe(true);
    expect(p).toContain("-SUBJ");
    expect(p).toContain(ETSY_PLA_SURFACE_RULES);
    expect(p).toContain(ETSY_REAL_PHOTO_RULES);
  });

  it("3D olmayan: gerçek foto kuralı var, PLA/3D kuralı yok", () => {
    const p = build("Takı", "x".repeat(1000));
    expect(p.length).toBeLessThanOrEqual(PROMPT_MAX);
    expect(p).toContain("-SUBJ");
    expect(p).toContain(ETSY_REAL_PHOTO_RULES);
    expect(p).not.toContain(ETSY_PLA_SURFACE_RULES);
    expect(p).not.toContain(ETSY_3D_PRINT_RULES);
  });

  it("kısa satıcı yönü kesilmez", () => {
    const direction = "Kitchen window, close crop.";
    expect(build("3D", direction, { subject: "Hedgehog", details: "round glasses" })).toContain(direction);
  });

  it("3D sahne önerileri mağaza şemasından geçer ve uzun kuralları taşımaz", () => {
    for (const name of Object.keys(ETSY_3D_PRODUCT_PROMPTS)) {
      const prompts = etsy3dImagePrompts(name, 10);
      for (const p of prompts) {
        expect(p.length).toBeLessThanOrEqual(1000);
        expect(p).not.toContain("FINAL AND OVERRIDING");
      }
      expect(EtsyImagePromptsSchema.safeParse({ prompts }).success).toBe(true);
    }
  });
});
