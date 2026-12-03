import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  buildGroupPayload,
  groupTitleFrom,
  inferVariantsFromSpecs,
  isValidPlan,
  type VariantMember,
} from "@/lib/ebay/variations";

describe("varyasyon planı", () => {
  const members: VariantMember[] = [
    { listingId: "a", title: "Neck Fan Black 4000mAh", specs: { Color: "Black", Brand: "X" } },
    { listingId: "b", title: "Neck Fan White 4000mAh", specs: { Colour: "White", Brand: "X" } },
    { listingId: "c", title: "Neck Fan Pink 4000mAh", specs: { color: "Pink", Brand: "X" } },
  ];

  it("Amazon tablosundaki farklı rengi bulur", () => {
    expect(inferVariantsFromSpecs(members)).toEqual({
      variesBy: ["Color"],
      values: { a: { Color: "Black" }, b: { Color: "White" }, c: { Color: "Pink" } },
    });
  });

  it("renk aynıysa beden ile birlikte ayırır", () => {
    const plan = inferVariantsFromSpecs([
      { listingId: "a", title: "", specs: { Color: "Black", Size: "S" } },
      { listingId: "b", title: "", specs: { Color: "Black", Size: "M" } },
      { listingId: "c", title: "", specs: { Color: "Red", Size: "S" } },
    ]);
    expect(plan?.variesBy).toEqual(["Color", "Size"]);
  });

  it("eksik değer ya da tekrar eden kombinasyon → plan yok", () => {
    expect(inferVariantsFromSpecs([
      { listingId: "a", title: "", specs: { Color: "Black" } },
      { listingId: "b", title: "", specs: {} },
    ])).toBeNull();
    expect(isValidPlan({ variesBy: ["Color"], values: { a: { Color: "Black" }, b: { Color: "black" } } }, ["a", "b"])).toBe(false);
  });

  it("grup başlığından varyant değeri çıkarılır", () => {
    const plan = { variesBy: ["Color"], values: { a: { Color: "Black" } } };
    expect(groupTitleFrom("Neck Fan Black 4000mAh", plan, "a")).toBe("Neck Fan 4000mAh");
  });

  it("grup gövdesi: ortak özelliklerden varyasyon adı düşer, renk görselleri ayırır", () => {
    const body = buildGroupPayload({
      title: "Neck Fan",
      description: "<p>x</p>",
      imageUrls: Array.from({ length: 20 }, (_, i) => `u${i}`),
      commonAspects: { Brand: ["X"], Color: ["Black"] },
      variesBy: ["Color"],
      values: [{ Color: "Black" }, { Color: "White" }, { Color: "Black" }],
      skus: ["s1", "s2"],
    });
    expect(body.aspects).toEqual({ Brand: ["X"] });
    expect((body.imageUrls as string[]).length).toBe(12);
    expect(body.variesBy).toEqual({
      aspectsImageVariesBy: ["Color"],
      specifications: [{ name: "Color", values: ["Black", "White"] }],
    });
  });
});
