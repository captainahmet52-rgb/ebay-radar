import { beforeEach, describe, expect, it, vi } from "vitest";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";
import { MIN_SOLD_COUNT } from "@/lib/depot-intake";
import type { PricingParams } from "@/lib/ebay/upload-strategy";

const depotFindMany = vi.fn();
const queryRaw = vi.fn();
const listingFindMany = vi.fn();
const productFindMany = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    depotProduct: { findMany: (...a: unknown[]) => depotFindMany(...a) },
    listing: { findMany: (...a: unknown[]) => listingFindMany(...a) },
    product: { findMany: (...a: unknown[]) => productFindMany(...a) },
    $queryRaw: (...a: unknown[]) => queryRaw(...a),
  },
}));

import {
  asStrategy,
  asDepotSource,
  buildCandidateWhere,
  withPrimeGroup,
  fetchStoreCandidates,
  resolvePricingParams,
  type CandidateContext,
  type StoreProfileInput,
} from "@/lib/ebay/upload-candidates";

describe("resolvePricingParams", () => {
  it("yeni ayarlar yokken eski fiyat ayarını korur", async () => {
    const p = await resolvePricingParams({ uploadEbaySite: "EBAY_US", uploadSourceMarket: "US", uploadProfitMarginPct: 25 });
    expect(p.margin).toBe(0.25);
    expect(p.marginTiers).toBeUndefined();
    expect(p.minProfit).toBeUndefined();
  });
  it("marj kademelerini ve minimum kârı fiyat girdisine taşır", async () => {
    const tiers = [{ upTo: 20, marginPct: 10 }, { upTo: null, marginPct: 25 }];
    const p = await resolvePricingParams({ uploadEbaySite: "EBAY_US", uploadSourceMarket: "US", uploadProfitMarginPct: 20, uploadMarginTiers: tiers, uploadMinProfitAmount: 3 });
    expect(p.marginTiers).toEqual(tiers);
    expect(p.minProfit).toBe(3);
  });
});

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
  depotSource: "mixed",
  priorityKeyword: null,
  priorityUntil: null,
};

function depot(id: string, asin: string, amazonPrice: number, title: string | null = `Item ${asin}`) {
  return { id, asin, title, imageUrl: null, category: "Toys", amazonMarket: "US", amazonPrice, ebayFeeRate: 0.136 };
}

beforeEach(() => {
  depotFindMany.mockReset();
  depotFindMany.mockResolvedValue([]); // Prime grubu + Normal grup: her aşama ayrı sorgu
  queryRaw.mockReset();
  queryRaw.mockResolvedValue([]);
  listingFindMany.mockReset();
  productFindMany.mockReset();
  productFindMany.mockResolvedValue([]);
  listingFindMany.mockResolvedValue([]);
  delete process.env.DEPOT_MAX_STORES_PER_PRODUCT;
});

describe("buildCandidateWhere: satış kanıtı kapısı", () => {
  it("teslimat ayarı kapalıyken eski koşulları korur", () => {
    expect(buildCandidateWhere(baseProfile, ctx, null)).toEqual(buildCandidateWhere(baseProfile, { ...ctx, maxDeliveryDays: null }, null));
  });
  it("açık teslim filtresini Prime AND grubuyla birlikte korur; bilinmeyen süre serbesttir", () => {
    const where = buildCandidateWhere(baseProfile, { ...ctx, maxDeliveryDays: 7 }, null);
    expect(where.OR).toEqual([{ deliveryDays: null }, { deliveryDays: { lte: 7 } }]);
    const grouped = withPrimeGroup(where, { isPrime: true });
    expect(grouped.AND).toEqual([{ isPrime: true }]);
    expect(grouped.OR).toEqual(where.OR);
  });
  it("her zaman soldCount >= MIN_SOLD_COUNT süzgeci içerir (anahtar kelimeli/kelimesiz, son-X-gün olsun olmasın)", () => {
    const plain = buildCandidateWhere(baseProfile, ctx, null) as { soldCount?: unknown };
    const keyword = buildCandidateWhere(baseProfile, ctx, "Christmas") as { soldCount?: unknown };
    const recent = buildCandidateWhere(baseProfile, { ...ctx, soldWithinDays: 30 }, null) as { soldCount?: unknown; lastSoldAt?: unknown };
    for (const w of [plain, keyword, recent]) expect(w.soldCount).toEqual({ gte: MIN_SOLD_COUNT });
    expect(recent.lastSoldAt).toBeDefined();
  });

  it("fetchStoreCandidates depoya giden sorguda soldCount süzgecini taşır", async () => {
    depotFindMany.mockResolvedValue([]);
    await fetchStoreCandidates({ profile: baseProfile, ctx, need: 2, exclude: new Set(), storeId: "me" });
    expect(depotFindMany).toHaveBeenCalled();
    const where = depotFindMany.mock.calls[0][0].where as { soldCount?: unknown };
    expect(where.soldCount).toEqual({ gte: MIN_SOLD_COUNT });
  });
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

describe("Amazon'un kendi markaları (aday aşamasında elenir)", () => {
  it("buildCandidateWhere başlıkta Amazon Basics/Essentials/... içerenleri NOT ile dışlar", () => {
    const w = buildCandidateWhere(baseProfile, ctx, null) as { NOT: { OR: { title: { contains: string; mode: string } }[] } };
    const phrases = w.NOT.OR.map((c) => c.title.contains);
    expect(phrases).toEqual(expect.arrayContaining(["Amazon Basics", "AmazonBasics", "Amazon Essentials", "Amazon Commercial", "Amazon Collection", "Amazon Aware"]));
    expect(w.NOT.OR.every((c) => c.title.mode === "insensitive")).toBe(true);
  });

  it("tema kelimesi varken de NOT korunur", () => {
    const w = buildCandidateWhere(baseProfile, ctx, "Christmas") as { NOT?: unknown; title: unknown };
    expect(w.NOT).toBeDefined();
    expect(w.title).toEqual({ contains: "Christmas", mode: "insensitive" });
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

  it("rakipten pahalı aday, sırası önde olsa da ucuz adaylardan sonra gelir; sayı dolduysa hiç alınmaz", async () => {
    const rows = [
      { ...depot("d1", "PAHALI", 10), competitorPrice: 11 },
      { ...depot("d2", "UCUZ", 10), competitorPrice: 40 },
      { ...depot("d3", "BILINMEZ", 10), competitorPrice: null },
    ];
    const run = async (need: number) => {
      depotFindMany.mockResolvedValueOnce(rows);
      const exclude = new Set<string>();
      const r = await fetchStoreCandidates({ profile: { ...baseProfile, depotSource: "prime" }, ctx, need, exclude, storeId: "me" });
      return { asins: r.candidates.map((c) => c.asin), pahaliAlindi: exclude.has("d1") };
    };
    expect(await run(3)).toEqual({ asins: ["UCUZ", "BILINMEZ", "PAHALI"], pahaliAlindi: true });
    depotFindMany.mockReset();
    depotFindMany.mockResolvedValue([]);
    expect(await run(2)).toEqual({ asins: ["UCUZ", "BILINMEZ"], pahaliAlindi: false });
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
      profile: { ...baseProfile, depotSource: "normal", priorityKeyword: "Christmas", priorityUntil: new Date("2026-12-15T00:00:00Z") },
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

  // Depo grubuna göre cevap veren sahte: Prime sorgusu (AND[0].isPrime=true) → prime listesi, diğeri → normal liste.
  // Aynı liste her çağrıda döner; tekrarı exclude kümesi eler (gerçek depo gibi sayfa 2 boş).
  function mockDepot(prime: ReturnType<typeof depot>[], normal: ReturnType<typeof depot>[]) {
    depotFindMany.mockImplementation(async (arg: { where: { AND: { isPrime?: boolean }[] }; skip: number }) =>
      arg.skip > 0 ? [] : arg.where.AND[0].isPrime === true ? prime : normal
    );
  }
  const rows = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => depot(`${prefix}${i}`, `${prefix}${i}`, 10));
  const groups = () => depotFindMany.mock.calls.map((c) => (c[0].where.AND[0].isPrime === true ? "P" : "N"));
  const run = (depotSource: string, need: number, extra: Partial<StoreProfileInput> = {}) =>
    fetchStoreCandidates({ profile: { ...baseProfile, depotSource, ...extra }, ctx, need, exclude: new Set(), storeId: "me" });

  it("prime: yalnız Prime sorgulanır; yetmese de Normal'e DÜŞMEZ", async () => {
    mockDepot(rows("P", 2), rows("N", 10));
    const r = await run("prime", 5);
    expect(r.candidates.map((c) => c.asin)).toEqual(["P0", "P1"]);
    expect(new Set(groups())).toEqual(new Set(["P"]));
    expect(depotFindMany.mock.calls[0][0].where.AND).toEqual([{ isPrime: true }]);
  });

  it("normal: yalnız Normal (false/null) sorgulanır; yetmese de Prime'a DÜŞMEZ", async () => {
    mockDepot(rows("P", 10), rows("N", 2));
    const r = await run("normal", 5);
    expect(r.candidates.map((c) => c.asin)).toEqual(["N0", "N1"]);
    expect(new Set(groups())).toEqual(new Set(["N"]));
    expect(depotFindMany.mock.calls[0][0].where.AND).toEqual([{ OR: [{ isPrime: false }, { isPrime: null }] }]);
  });

  it("mixed: yarı yarıya (need 10 → 5 Prime + 5 Normal), iki sorgu yeter", async () => {
    mockDepot(rows("P", 20), rows("N", 20));
    const r = await run("mixed", 10);
    expect(r.candidates.map((c) => c.asin)).toEqual(["P0", "P1", "P2", "P3", "P4", "N0", "N1", "N2", "N3", "N4"]);
    expect(groups()).toEqual(["P", "N"]);
  });

  it("mixed: tek sayıda Prime yukarı yuvarlanır (need 5 → 3 Prime + 2 Normal)", async () => {
    mockDepot(rows("P", 20), rows("N", 20));
    const r = await run("mixed", 5);
    expect(r.candidates.map((c) => c.asin)).toEqual(["P0", "P1", "P2", "N0", "N1"]);
  });

  it("mixed: Normal boşsa eksiği Prime tamamlar (P, N, P)", async () => {
    mockDepot(rows("P", 20), []);
    const r = await run("mixed", 4);
    expect(r.candidates.map((c) => c.asin)).toEqual(["P0", "P1", "P2", "P3"]);
    expect(groups()).toEqual(["P", "N", "P"]);
  });

  it("mixed: Prime azsa eksiği Normal tamamlar; son aşama gereksizse sorgu atmaz", async () => {
    mockDepot(rows("P", 1), rows("N", 20));
    const r = await run("mixed", 6);
    expect(r.candidates.map((c) => c.asin)).toEqual(["P0", "N0", "N1", "N2", "N3", "N4"]);
    expect(groups()).toEqual(["P", "N"]); // 3. aşama (Prime tamamlama) çalışmadı
  });

  it("aynı ürün iki kez seçilmez (iki depoda da görünse bile)", async () => {
    const dup = depot("same", "SAME", 10);
    mockDepot([dup, ...rows("P", 3)], [dup, ...rows("N", 3)]);
    const r = await run("mixed", 6);
    const asins = r.candidates.map((c) => c.asin);
    expect(asins.filter((x) => x === "SAME")).toHaveLength(1);
    expect(new Set(asins).size).toBe(asins.length);
  });

  it("bilinmeyen değer mixed gibi davranır", async () => {
    mockDepot(rows("P", 20), rows("N", 20));
    const r = await run("garip", 4);
    expect(r.candidates.map((c) => c.asin)).toEqual(["P0", "P1", "N0", "N1"]);
    expect(asDepotSource("garip")).toBe("mixed");
    expect(asDepotSource("prime")).toBe("prime");
    expect(asDepotSource("normal")).toBe("normal");
  });

  it("tema kelimesi her aşamanın İÇİNDE önce gelir (mixed: P+tema, P, N+tema, N, P+tema, P)", async () => {
    const r = await run("mixed", 3, { priorityKeyword: "Christmas", priorityUntil: new Date("2026-12-15T00:00:00Z") });
    expect(r.candidates).toEqual([]);
    const shape = depotFindMany.mock.calls.map((c) => [c[0].where.AND[0].isPrime === true ? "P" : "N", c[0].where.title ? "kw" : "all"]);
    expect(shape).toEqual([["P", "kw"], ["P", "all"], ["N", "kw"], ["N", "all"], ["P", "kw"], ["P", "all"]]);
  });

  it("ASIN'i başka pazarda Product olan aday atlanır, tarama sıradaki adayla sürer (sayfa başına tek sorgu)", async () => {
    // UK deposundaki XM1 zaten US Product → listelenirse US fiyat/stok kaynağı kullanılırdı
    depotFindMany.mockResolvedValueOnce([
      { ...depot("d1", "XM1", 10), amazonMarket: "UK" },
      { ...depot("d2", "OK1", 10), amazonMarket: "UK" },
      { ...depot("d3", "SAME", 10), amazonMarket: "UK" },
    ]);
    productFindMany.mockResolvedValue([
      { asin: "XM1", amazonMarket: "US" },
      { asin: "SAME", amazonMarket: "UK" }, // aynı pazar → sorun yok
    ]);
    const r = await fetchStoreCandidates({ profile: baseProfile, ctx: { ...ctx, market: "UK" }, need: 5, exclude: new Set(), storeId: "me" });
    expect(r.candidates.map((c) => c.asin)).toEqual(["OK1", "SAME"]);
    expect(productFindMany).toHaveBeenCalledTimes(1);
    expect(productFindMany.mock.calls[0][0].where.asin.in).toEqual(["XM1", "OK1", "SAME"]);
    // elenen ASIN için mağaza kullanım sorgusu da yapılmaz
    expect((queryRaw.mock.calls[0][0] as { values: unknown[] }).values).not.toContain("XM1");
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

describe("varyant ailesi: mağaza başına en fazla 1 renk/ölçü", () => {
  const CUBE_BEIGE = 'Amazon Basics Collapsible Fabric Storage Cubes Organizer with Handles, 10.5" x 11", Beige, 6-Pack';
  const CUBE_GRAY = "Amazon Basics Collapsible Fabric Storage Cubes Organizer with Handles, 13 inch, Gray, 6-Pack";
  const run = (need = 5, ebaySite?: string) =>
    fetchStoreCandidates({ profile: baseProfile, ctx: { ...ctx, ebaySite }, need, exclude: new Set(), storeId: "me" });

  it("mağazada canlı olan ürünün varyantını aday yapmaz", async () => {
    listingFindMany.mockResolvedValueOnce([{ product: { title: CUBE_BEIGE } }]);
    depotFindMany.mockResolvedValueOnce([depot("d1", "A1", 10, CUBE_GRAY), depot("d2", "A2", 10, "Portable Neck Fan Rechargeable")]);
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["A2"]);
  });

  it("aynı çağrıda aynı aileden yalnız biri seçilir; null anahtarlar tekilleştirilmez", async () => {
    depotFindMany.mockResolvedValueOnce([
      depot("d1", "A1", 10, CUBE_BEIGE),
      depot("d2", "A2", 10, CUBE_GRAY),
      depot("d3", "A3", 10, null),
      depot("d4", "A4", 10, null),
    ]);
    expect((await run()).candidates.map((c) => c.asin)).toEqual(["A1", "A3", "A4"]);
  });

  it("tema ve normal aşama arasında da aile paylaşılır", async () => {
    depotFindMany
      .mockResolvedValueOnce([depot("t1", "T1", 10, CUBE_BEIGE)])
      .mockResolvedValueOnce([depot("n1", "N1", 10, CUBE_GRAY), depot("n2", "N2", 10, "Portable Neck Fan Rechargeable")]);
    const r = await fetchStoreCandidates({
      profile: { ...baseProfile, priorityKeyword: "Cube", priorityUntil: new Date("2026-12-15T00:00:00Z") },
      ctx,
      need: 3,
      exclude: new Set(),
      storeId: "me",
    });
    expect(r.candidates.map((c) => c.asin)).toEqual(["T1", "N2"]);
  });

  it("canlı ilan sorgusu mağaza, bitmemiş durum ve eBay sitesiyle sınırlı + üst sınırlıdır", async () => {
    depotFindMany.mockResolvedValueOnce([]);
    await run(5, "EBAY_US");
    const q = listingFindMany.mock.calls[0][0] as { where: Record<string, unknown>; take: number };
    expect(q.where).toEqual({ ebayAccountId: "me", status: { not: "ended" }, ebaySite: "EBAY_US" });
    expect(q.take).toBe(25000);
  });
});
