import { describe, expect, it } from "vitest";
import { ETSY_CATALOG, ETSY_CUSTOM_CATEGORY } from "@/lib/etsy-catalog";
import { CHINA_CATALOG } from "@/lib/etsy/china-catalog";
import { radarKeyword } from "@/lib/etsy/radar-keywords";
import { dailySalesFromDays, isYoungFast, radarQuerySchema, radarScore } from "@/lib/etsy/radar-query";

describe("Etsy radar keyword catalog", () => {
  it("has a unique ASCII English keyword for every supported catalog item", () => {
    const pairs = ETSY_CATALOG.filter((entry) => entry.name !== ETSY_CUSTOM_CATEGORY && entry.name !== "Digital")
      .flatMap((entry) => entry.subCategories.map((sub) => ({ category: entry.name, sub })));
    const words = pairs.map(({ category, sub }) => radarKeyword(category, sub));
    expect(words.every((word) => word !== null && word.length >= 2 && word.length <= 80 &&
      /^[\x20-\x7E]+$/.test(word) && !word.includes(","))).toBe(true);
    expect(new Set(words).size).toBe(words.length);
    expect(pairs.filter((pair) => pair.category === "3D").every(({ category, sub }) =>
      radarKeyword(category, sub)?.startsWith("3D printed "))).toBe(true);
  });
});

describe("Çin kataloğu", () => {
  it("adlar ve aramalar bizim katalogla çakışmaz", () => {
    const names = ETSY_CATALOG.map((entry) => entry.name);
    expect(CHINA_CATALOG.filter((entry) => names.includes(entry.name))).toEqual([]);
    const ours = ETSY_CATALOG.flatMap((entry) => entry.subCategories.map((sub) => radarKeyword(entry.name, sub)?.toLowerCase()));
    const queries = CHINA_CATALOG.flatMap((entry) => entry.searches.map((s) => s.query));
    expect(new Set(queries).size).toBe(queries.length);
    expect(queries.every((q) => q.length >= 2 && q.length <= 80 && /^[\x20-\x7E]+$/.test(q) && !ours.includes(q.toLowerCase()))).toBe(true);
    expect(CHINA_CATALOG.every((entry) => entry.searches.every((s) => radarKeyword(entry.name, s.name) === s.query))).toBe(true);
    expect(radarKeyword(CHINA_CATALOG[0].name, "yok")).toBeNull();
  });
});

describe("Etsy radar validation and pure helpers", () => {
  it("rejects unknown categories, invalid subcategories, long queries and pages over 500", () => {
    expect(radarQuerySchema.safeParse({ category: "unknown" }).success).toBe(false);
    expect(radarQuerySchema.safeParse({ category: "3D", subCategory: "unknown" }).success).toBe(false);
    expect(radarQuerySchema.safeParse({ q: "x".repeat(61) }).success).toBe(false);
    expect(radarQuerySchema.safeParse({ page: 501 }).success).toBe(false);
  });
  it("scores, calculates daily sales and identifies young fast shops", () => {
    expect(radarScore({ bestseller: true, popular: true, reviewCount: 10, searchCount: 3, isAd: false })).toBeGreaterThan(0);
    expect(dailySalesFromDays([{ day: "2026-01-01", totalSales: 1 }])).toBeNull();
    expect(dailySalesFromDays([{ day: "2026-01-01", totalSales: 8 },
      { day: "2026-01-03", totalSales: 18 }])).toBe(5);
    expect(dailySalesFromDays([{ day: "2026-01-01", totalSales: 8 },
      { day: "2026-01-03", totalSales: 7 }])).toBeNull();
    expect(isYoungFast({ openedYear: 2026, dailySales: 5 }, new Date("2026-12-23"))).toBe(true);
    expect(isYoungFast({ openedYear: 2024, dailySales: 10 }, new Date("2026-12-23"))).toBe(false);
  });
});
