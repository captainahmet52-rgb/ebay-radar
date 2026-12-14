import { beforeEach, describe, expect, it, vi } from "vitest";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";
import type { PricingParams } from "@/lib/ebay/upload-strategy";

const depotFindMany = vi.fn();
const queryRaw = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    depotProduct: { findMany: (...a: unknown[]) => depotFindMany(...a) },
    $queryRaw: (...a: unknown[]) => queryRaw(...a),
  },
}));

import {
  asStrategy,
  buildCandidateWhere,
  fetchStoreCandidates,
  type CandidateContext,
  type StoreProfileInput,
} from "@/lib/ebay/upload-candidates";

const pricing: PricingParams = {
  marketplace: EBAY_MARKETPLACES.EBAY_US,
  commission: 0.136,
  margin: 0.2,
  extraRate: 0.0155,
  extraSourceFixed: 0,
  ebayPerSource: 1,
};
const ctx: CandidateContext = {
  market: "US",
  minAmazon: 1,
  maxAmazon: 500,
  soldWithinDays: null,
  pricing,
  now: new Date("2026-12-12T00:00:00Z"),
};
const baseProfile: StoreProfileInput = {
  uploadCategories: [],
  ebayPriceMin: null,
  ebayPriceMax: null,
  uploadPriceStrategy: "mixed",
  priorityKeyword: null,
  priorityUntil: null,
};

function depot(id: string, asin: string, amazonPrice: number) {
  return { id, asin, title: `Item ${asin}`, imageUrl: null, category: "Toys", amazonMarket: "US", amazonPrice, ebayFeeRate: 0.136 };
}

beforeEach(() => {
  depotFindMany.mockReset();
  queryRaw.mockReset();
  queryRaw.mockResolvedValue([]);
  delete process.env.DEPOT_MAX_STORES_PER_PRODUCT;
});

describe("buildCandidateWhere", () => {
  it("aktif + stokta + pazar + fiyat aralığı; kategori yoksa kategori süzgeci yok", () => {
    const w = buildCandidateWhere(baseProfile, ctx, null) as Record<string, unknown>;
    expect(w.status).toBe("active");
    expect(w.amazonStockStatus).toBe("in_stock");
    expect(w.amazonMarket).toBe("US");
    expect(w.category).toBeUndefined();
    expect(w.title).toBeUndefined();
    expect(w.amazonPrice).toMatchObject({ not: null, gte: 1, lte: 500 });
  });

  it("kategori, tema kelimesi ve son-X-gün süzgeçlerini ekler", () => {
    const w = buildCandidateWhere(
      { ...baseProfile, uploadCategories: ["Toys", "Home"] },
      { ...ctx, soldWithinDays: 7 },
      "Christmas"
    ) as Record<string, unknown>;
    expect(w.category).toEqual({ in: ["Toys", "Home"] });
    expect(w.title).toEqual({ contains: "Christmas", mode: "insensitive" });
    expect((w.lastSoldAt as { gte: Date }).gte.toISOString()).toBe("2026-12-05T00:00:00.000Z");
  });

  it("eBay fiyat bandı Amazon aralığını daraltır ve genel aralıkla kesişir", () => {
    const w = buildCandidateWhere({ ...baseProfile, ebayPriceMin: 15, ebayPriceMax: 25 }, ctx, null) as {
      amazonPrice: { gte: number; lte: number };
    };
    expect(w.amazonPrice.gte).toBeGreaterThan(5);
    expect(w.amazonPrice.lte).toBeLessThan(25);
    expect(w.amazonPrice.gte).toBeLessThan(w.amazonPrice.lte);
  });
});

describe("asStrategy", () => {
  it("bilinmeyeni mixed yapar", () => {
    expect(asStrategy("cheap")).toBe("cheap");
    expect(asStrategy("expensive")).toBe("expensive");
    expect(asStrategy("zzz")).toBe("mixed");
  });
});

describe("fetchStoreCandidates", () => {
  it("need 0 ise sorgu yapmaz", async () => {
    const r = await fetchStoreCandidates({ profile: baseProfile, ctx, need: 0, exclude: new Set(), storeId: "me" });
    expect(r.candidates).toEqual([]);
    expect(depotFindMany).not.toHaveBeenCalled();
  });

  it("tavana ulaşmış ASIN ve dışlanan id'leri eler; seçilenleri exclude'a ekler", async () => {
    depotFindMany.mockResolvedValueOnce([depot("d1", "A1", 10), depot("d2", "A2", 10), depot("d3", "A3", 10)]);
    queryRaw.mockResolvedValueOnce([{ asin: "A2", others: 5, own: false }]); // A2 5 mağazada yayında (tavan)
    const exclude = new Set<string>(["d3"]);
    const r = await fetchStoreCandidates({ profile: baseProfile, ctx, need: 5, exclude, storeId: "me" });
    expect(r.candidates.map((c) => c.asin)).toEqual(["A1"]);
    expect(exclude.has("d1")).toBe(true);
    // her adayın hesaplanan eBay fiyatı vardır
    expect(r.candidates[0].ebayPrice).toBeGreaterThan(10);
  });

  it("KESİN fiyat bandı dışında kalan adayı eler", async () => {
    // Amazon $5 → eBay ≈ $8 (band 15–25 dışı); Amazon $14 → ≈ $22 (içeride)
    depotFindMany.mockResolvedValueOnce([depot("d1", "LOW", 5), depot("d2", "OK", 14)]);
    const r = await fetchStoreCandidates({
      profile: { ...baseProfile, ebayPriceMin: 15, ebayPriceMax: 25 },
      ctx,
      need: 5,
      exclude: new Set(),
      storeId: "me",
    });
    expect(r.candidates.map((c) => c.asin)).toEqual(["OK"]);
  });

  it("aktif tema varsa önce tema eşleşenleri alır, kalanı normal sırayla tamamlar", async () => {
    depotFindMany
      .mockResolvedValueOnce([depot("t1", "XMAS1", 10)]) // tema aşaması
      .mockResolvedValueOnce([depot("n1", "N1", 10), depot("n2", "N2", 10)]); // normal aşama
    const r = await fetchStoreCandidates({
      profile: { ...baseProfile, priorityKeyword: "Christmas", priorityUntil: new Date("2026-12-15T00:00:00Z") },
      ctx,
      need: 3,
      exclude: new Set(),
      storeId: "me",
    });
    expect(r.candidates.map((c) => c.asin)).toEqual(["XMAS1", "N1", "N2"]);
    expect(r.priorityMatched).toBe(1);
    const firstWhere = depotFindMany.mock.calls[0][0].where as { title?: unknown };
    expect(firstWhere.title).toEqual({ contains: "Christmas", mode: "insensitive" });
    const secondWhere = depotFindMany.mock.calls[1][0].where as { title?: unknown };
    expect(secondWhere.title).toBeUndefined();
  });

  it("rotasyonla yakın zamanda kapatılan ASIN'leri (excludeAsins) aday yapmaz", async () => {
    depotFindMany.mockResolvedValueOnce([depot("d1", "ROT", 10), depot("d2", "OK", 10)]);
    const r = await fetchStoreCandidates({
      profile: baseProfile,
      ctx,
      need: 5,
      exclude: new Set(),
      storeId: "me",
      excludeAsins: new Set(["ROT"]),
    });
    expect(r.candidates.map((c) => c.asin)).toEqual(["OK"]);
    // elenen ürünün ASIN'i için "alınmış mı" sorgusuna da gerek yoktur
    expect((queryRaw.mock.calls[0][0] as { values: unknown[] }).values).toContain("OK");
    expect((queryRaw.mock.calls[0][0] as { values: unknown[] }).values).not.toContain("ROT");
  });

  it("süresi dolmuş tema yok sayılır", async () => {
    depotFindMany.mockResolvedValueOnce([depot("n1", "N1", 10)]);
    await fetchStoreCandidates({
      profile: { ...baseProfile, priorityKeyword: "Christmas", priorityUntil: new Date("2026-12-01T00:00:00Z") },
      ctx,
      need: 1,
      exclude: new Set(),
      storeId: "me",
    });
    expect(depotFindMany).toHaveBeenCalledTimes(1);
    expect((depotFindMany.mock.calls[0][0].where as { title?: unknown }).title).toBeUndefined();
  });

  it("fiyat stratejisi sıralamayı belirler", async () => {
    depotFindMany.mockResolvedValue([]);
    await fetchStoreCandidates({ profile: { ...baseProfile, uploadPriceStrategy: "cheap" }, ctx, need: 1, exclude: new Set(), storeId: "me" });
    expect(depotFindMany.mock.calls[0][0].orderBy[0]).toEqual({ amazonPrice: "asc" });
  });
});

describe("ürün başına mağaza tavanı (DEPOT_MAX_STORES_PER_PRODUCT)", () => {
  const run = (need = 5) =>
    fetchStoreCandidates({ profile: baseProfile, ctx: { ...ctx, ebaySite: "EBAY_US" }, need, exclude: new Set(), storeId: "me" });

  it("varsayılan tavan 1: başka mağazada yayında olan ürün verilmez (eski özel davranış)", async () => {
    depotFindMany.mockResolvedValueOnce([depot("d1", "TAKEN", 10), depot("d2", "FREE", 10)]);
    queryRaw.mockResolvedValueOnce([{ asin: "TAKEN", others: 1, own: false }]);
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["FREE"]);
  });

  it("env tavan 5: 5 mağazada olan ürün verilmez, 4'te olan verilir", async () => {
    process.env.DEPOT_MAX_STORES_PER_PRODUCT = "5";
    depotFindMany.mockResolvedValueOnce([depot("d1", "FULL", 10), depot("d2", "FOUR", 10)]);
    queryRaw.mockResolvedValueOnce([
      { asin: "FULL", others: 5, own: false },
      { asin: "FOUR", others: 4, own: false },
    ]);
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["FOUR"]);
  });

  it("env ile tavan değişir (tavan 2)", async () => {
    process.env.DEPOT_MAX_STORES_PER_PRODUCT = "2";
    depotFindMany.mockResolvedValueOnce([depot("d1", "TWO", 10), depot("d2", "ONE", 10)]);
    queryRaw.mockResolvedValueOnce([
      { asin: "TWO", others: 2, own: false },
      { asin: "ONE", others: 1, own: false },
    ]);
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["ONE"]);
  });

  it("daha az mağazada olan ürünler öne gelir", async () => {
    process.env.DEPOT_MAX_STORES_PER_PRODUCT = "5";
    depotFindMany.mockResolvedValueOnce([depot("d1", "A", 10), depot("d2", "B", 10), depot("d3", "C", 10)]);
    queryRaw.mockResolvedValueOnce([
      { asin: "A", others: 3, own: false },
      { asin: "C", others: 1, own: false },
    ]); // B hiç kullanılmıyor
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["B", "C", "A"]);
  });

  it("kendi ilanı çift sayılmaz: sayım başka mağazalardandır; kendisinde zaten olan ürün aday olmaz", async () => {
    process.env.DEPOT_MAX_STORES_PER_PRODUCT = "5";
    depotFindMany.mockResolvedValueOnce([depot("d1", "MINE", 10), depot("d2", "EDGE", 10)]);
    queryRaw.mockResolvedValueOnce([
      { asin: "MINE", others: 4, own: true }, // 4 başka + kendisi: kendisinde var → aday değil
      { asin: "EDGE", others: 4, own: false }, // 4 başka, kendisinde yok → 5. mağaza olabilir
    ]);
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["EDGE"]);
  });

  it("sayım sorgusu pazar (eBay sitesi) ve mağaza id'siyle yapılır", async () => {
    depotFindMany.mockResolvedValueOnce([depot("d1", "A", 10)]);
    await run();
    expect((queryRaw.mock.calls[0][0] as { values: unknown[] }).values).toEqual(expect.arrayContaining(["A", "me", "EBAY_US"]));
  });
});
