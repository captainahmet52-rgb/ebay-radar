import { beforeEach, describe, expect, it, vi } from "vitest";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";

const depotFindMany = vi.fn();
const userBrandFindMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    blockedBrand: { findMany: async () => [] },
    userRivalStore: { findMany: async () => [] },
    userBlockedBrand: { findMany: (...a: unknown[]) => userBrandFindMany(...a) },
    depotProduct: { findMany: (...a: unknown[]) => depotFindMany(...a) },
    listing: { findMany: async () => [] },
    product: { findMany: async () => [] },
    $queryRaw: async () => [],
  },
}));

import { checkVero } from "@/lib/ebay/vero";
import { fetchStoreCandidates, type CandidateContext } from "@/lib/ebay/upload-candidates";

beforeEach(() => {
  depotFindMany.mockReset();
  userBrandFindMany.mockReset();
  userBrandFindMany.mockResolvedValue([{ name: "Acme" }]);
  delete process.env.DEPOT_MAX_STORES_PER_PRODUCT;
});

describe("checkVero: kullanıcı listesi", () => {
  it("marka alanı ve başlık eşleşmesini engeller", async () => {
    const r = await checkVero({ brand: "Acme", title: "Phone Holder" }, "u1");
    expect(r).toEqual({ blocked: true, matched: "Acme", reason: "Kendi yasaklı marka listende: Acme" });
    expect((await checkVero({ brand: null, title: "ACME phone holder" }, "u1")).blocked).toBe(true);
    expect(userBrandFindMany).toHaveBeenCalledWith({ where: { userId: "u1" }, select: { name: true } });
  });
  it("userId yokken eski sonuç", async () => {
    expect((await checkVero({ brand: "Acme", title: "Phone Holder" })).blocked).toBe(false);
    expect(userBrandFindMany).not.toHaveBeenCalled();
  });
});

describe("aday eleme", () => {
  const ctx: CandidateContext = {
    market: "US",
    minAmazon: 1,
    maxAmazon: 500,
    soldWithinDays: null,
    pricing: { marketplace: EBAY_MARKETPLACES.EBAY_US, commission: 0.136, margin: 0.2, extraRate: 0, extraSourceFixed: 0, ebayPerSource: 1 },
  };
  const profile = {
    uploadCategories: [],
    ebayPriceMin: null,
    ebayPriceMax: null,
    uploadPriceStrategy: "mixed",
    depotSource: "prime",
    priorityKeyword: null,
    priorityUntil: null,
  };
  // İlk sayfa (100) tümü yasaklı: yer sonraki sayfadan dolmalı
  const rows = Array.from({ length: 102 }, (_, i) => ({
    id: `d${i}`,
    asin: `A${i}`,
    title: i < 100 ? `Acme Widget ${i}` : `Widget number ${i} ${"xyz".repeat(i - 99)}`,
    imageUrl: null,
    category: "Toys",
    amazonMarket: "US",
    amazonPrice: 10,
    ebayFeeRate: 0.136,
  }));
  const run = (userId?: string) => {
    depotFindMany.mockImplementation(async (a: { skip: number; take: number }) => rows.slice(a.skip, a.skip + a.take));
    return fetchStoreCandidates({ profile, ctx: { ...ctx, userId }, need: 2, exclude: new Set(), storeId: "s1" });
  };

  it("yasaklı başlık elenir, eksik yer başka adayla dolar; liste tek kez okunur", async () => {
    const { candidates } = await run("u1");
    expect(candidates.map((c) => c.id)).toEqual(["d100", "d101"]);
    expect(userBrandFindMany).toHaveBeenCalledTimes(1);
  });
  it("userId yokken aday listesi eskisi gibi", async () => {
    const { candidates } = await run();
    expect(candidates[0].id).toBe("d0");
    expect(userBrandFindMany).not.toHaveBeenCalled();
  });
});
