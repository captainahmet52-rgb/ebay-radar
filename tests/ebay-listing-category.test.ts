import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("ioredis", () => ({
  default: class {
    get = async () => null;
    set = async () => "OK";
    on = () => this;
  },
}));
vi.mock("@/lib/ebay/oauth", () => ({ getApplicationToken: async () => "tok" }));

import { getRequiredAspects, pickSuggestion, suggestListingCategory } from "@/lib/ebay/taxonomy";

const sug = (categoryId: string, root: string) => ({
  category: { categoryId },
  categoryTreeNodeAncestors: [{ categoryId: "ara" }, { categoryId: root }],
});
const ROD = sug("112084", "20081"); // Antiques > Stair & Carpet Rods
const HOME = sug("178055", "11700");
const MOTORS = sug("35625", "6000");

let us: unknown[] = [];
beforeEach(() => {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.pathname.endsWith("get_default_category_tree_id")) {
      return json({ categoryTreeId: url.searchParams.get("marketplace_id") === "EBAY_MOTORS_US" ? "100" : "0" });
    }
    const isMotors = url.pathname.includes("/category_tree/100/");
    if (url.pathname.endsWith("get_category_suggestions")) return json({ categorySuggestions: isMotors ? [MOTORS] : us });
    if (!isMotors) return json({ errors: [{ message: "kategori yok" }] }, 400);
    return json({ aspects: [{ localizedAspectName: "Brand", aspectConstraint: { aspectRequired: true } }] });
  });
});

describe("pickSuggestion", () => {
  it("antika/koleksiyon önerisini atlar, başka öneri yoksa onu kullanır", () => {
    expect(pickSuggestion({ categorySuggestions: [ROD, HOME] })).toEqual({ id: "178055", collectibleFirst: true });
    expect(pickSuggestion({ categorySuggestions: [ROD] }).id).toBe("112084");
    expect(pickSuggestion({})).toEqual({ id: null, collectibleFirst: false });
  });
});

describe("suggestListingCategory", () => {
  it("antikaya düşen araç parçası Motors'a gider", async () => {
    us = [ROD, HOME];
    expect(await suggestListingCategory("Transmission Clutch Spring Compressor", null, "EBAY_US")).toEqual({
      categoryId: "35625",
      offerMarketplaceId: "EBAY_MOTORS",
    });
  });
  it("rakip Motors'taysa Motors'a gider", async () => {
    us = [HOME];
    const rival = { title: "Pin Lock Set", categoryPath: "eBay Motors > Parts & Accessories" };
    expect((await suggestListingCategory("Pin Lock Set", rival, "EBAY_US")).offerMarketplaceId).toBe("EBAY_MOTORS");
  });
  it("araç kelimesi olsa da normal kategorisi doğruysa ve başka pazarda Motors kullanılmaz", async () => {
    us = [HOME];
    expect(await suggestListingCategory("Car Shaped Funnel", null, "EBAY_US")).toEqual({
      categoryId: "178055",
      offerMarketplaceId: "EBAY_US",
    });
    us = [ROD, HOME];
    expect((await suggestListingCategory("Car Clutch Tool", null, "EBAY_GB")).offerMarketplaceId).toBe("EBAY_GB");
    expect((await suggestListingCategory("Glass Vase", null, "EBAY_US")).categoryId).toBe("178055");
  });
});

it("Motors kategorisinin zorunlu alanları Motors ağacından okunur, başka pazarda hata gizlenmez", async () => {
  expect(await getRequiredAspects("35625", "EBAY_US")).toEqual(["Brand"]);
  await expect(getRequiredAspects("35625", "EBAY_GB")).rejects.toThrow(/400/);
});
