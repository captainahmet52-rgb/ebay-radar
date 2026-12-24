import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS, filterItems, type ResearchFilters } from "@/lib/etsy/research-filter";
import type { RadarMatchItem } from "@/types/etsy-radar";

const item = (productId: string, over: Partial<RadarMatchItem> = {}): RadarMatchItem =>
  ({ productId, title: productId, imageUrl: null, price: 1, currency: "CNY", soldCount: 100, risk: null, priceUsd: 5, ...over });
const items = [
  item("a"),
  item("b", { soldCount: null, priceUsd: null }),
  item("c", { soldCount: 5000, priceUsd: 2, sent: true }),
  item("d", { soldCount: 500, priceUsd: 9, risk: "marka" }),
];
const ids = (over: Partial<ResearchFilters>) => filterItems(items, { ...DEFAULT_FILTERS, ...over }).map((entry) => entry.productId).join("");

describe("research filter", () => {
  it("filters and hides unknown values only when a bound is set", () => {
    expect(ids({})).toBe("abcd");
    expect(ids({ unsentOnly: true })).toBe("abd");
    expect(ids({ safeOnly: true })).toBe("abc");
    expect(ids({ minSold: 500 })).toBe("cd");
    expect(ids({ minUsd: "3" })).toBe("ad");
    expect(ids({ maxUsd: "5" })).toBe("ac");
  });
  it("hides unfetched reviews while a review filter is on", () => {
    const review = (rating: number, reviewCount: number, photoReviewCount: number) => ({ status: "done" as const, rating, reviewCount, photoReviewCount });
    const list = [
      item("a", { review: review(4.9, 120, 4) }),
      item("b", { review: review(4.2, 7, 0) }),
      item("c", { review: { status: "pending", rating: null, reviewCount: null, photoReviewCount: null } }),
      item("d"),
      item("e", { review: review(0, 0, 0) }),
    ];
    const pick = (over: Partial<ResearchFilters>) => filterItems(list, { ...DEFAULT_FILTERS, ...over }).map((entry) => entry.productId).join("");
    expect(pick({})).toBe("abcde");
    expect(pick({ reviewed: true })).toBe("ab");
    expect(pick({ photoReviewed: true })).toBe("a");
    expect(pick({ minRating: 4.5 })).toBe("a");
    expect(pick({ minReviews: 10 })).toBe("a");
  });
  it("sorts with unknown values last without mutating the input", () => {
    expect(ids({ sort: "sold" })).toBe("cdab");
    expect(ids({ sort: "cheap" })).toBe("cadb");
    expect(ids({ sort: "expensive" })).toBe("dacb");
    expect(ids({})).toBe("abcd");
  });
});
