import { describe, it, expect } from "vitest";
import { IntakeProductSchema, MIN_SOLD_COUNT, buildDepotData, isSaleProven, normalizeCompetitorAspects } from "@/lib/depot-intake";

const base = { asin: "B0TESTASIN1" };

function parse(extra: Record<string, unknown> = {}) {
  return IntakeProductSchema.safeParse({ ...base, ...extra });
}

describe("depot intake: rakip ilan alanları (hepsi isteğe bağlı)", () => {
  it("eski Radar (alan yok) hâlâ geçerli ve rakip alanları boş kalır", () => {
    const r = parse({ title: "Neck Fan", amazonPrice: 12.5 });
    expect(r.success).toBe(true);
    if (!r.success) return;
    const data = buildDepotData(r.data);
    expect(data.competitorTitle).toBeUndefined();
    expect(data.competitorAspects).toBeUndefined();
  });

  it("alanları ayrıştırır, metni kırpar", () => {
    const r = parse({
      competitorItemId: "  1234567890  ",
      competitorTitle: " Portable Neck Fan Bladeless Rechargeable ",
      competitorCategoryPath: "Home & Garden > Fans",
      competitorAspects: { brand: "JISULIFE", color: "Black", mpn: " JS-01 ", bogus: "x" },
    });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.competitorItemId).toBe("1234567890");
    expect(r.data.competitorTitle).toBe("Portable Neck Fan Bladeless Rechargeable");
    expect(r.data.competitorAspects).toEqual({ brand: "JISULIFE", color: "Black", mpn: "JS-01" });
  });

  it("null ve boş metin = yok (null ile mevcut değer EZİLMEZ → undefined)", () => {
    const r = parse({
      competitorItemId: null,
      competitorTitle: "   ",
      competitorCategoryPath: null,
      competitorAspects: null,
    });
    expect(r.success).toBe(true);
    if (!r.success) return;
    const data = buildDepotData(r.data);
    expect(data.competitorItemId).toBeUndefined();
    expect(data.competitorTitle).toBeUndefined();
    expect(data.competitorCategoryPath).toBeUndefined();
    expect(data.competitorAspects).toBeUndefined();
  });

  it("uzunluk sınırları: itemId 40, başlık 200, kategori yolu 300", () => {
    expect(parse({ competitorItemId: "x".repeat(41) }).success).toBe(false);
    expect(parse({ competitorItemId: "x".repeat(40) }).success).toBe(true);
    expect(parse({ competitorTitle: "t".repeat(201) }).success).toBe(false);
    expect(parse({ competitorTitle: "t".repeat(200) }).success).toBe(true);
    expect(parse({ competitorCategoryPath: "c".repeat(301) }).success).toBe(false);
    expect(parse({ competitorCategoryPath: "c".repeat(300) }).success).toBe(true);
  });

  it("aspect: boş değerler düşer, 120 karakteri aşan değer düşer (ürünü reddettirmez)", () => {
    const r = parse({ competitorAspects: { brand: "", color: "  ", size: "L", material: "m".repeat(121), model: 5 } });
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data.competitorAspects).toEqual({ size: "L" });
  });

  it("hiç geçerli aspect kalmazsa alan yok sayılır", () => {
    expect(normalizeCompetitorAspects({ brand: "", mpn: "" })).toBeUndefined();
    expect(normalizeCompetitorAspects([])).toBeUndefined();
    expect(normalizeCompetitorAspects("x")).toBeUndefined();
    const r = parse({ competitorAspects: { brand: "" } });
    expect(r.success && buildDepotData(r.data).competitorAspects).toBeUndefined();
  });

  it("create ve update AYNI veriyi kullanır: dolu alan yazılır", () => {
    const r = parse({ competitorTitle: "Neck Fan", competitorAspects: { upc: "012345678905" } });
    expect(r.success).toBe(true);
    if (!r.success) return;
    const data = buildDepotData(r.data);
    expect(data.competitorTitle).toBe("Neck Fan");
    expect(data.competitorAspects).toEqual({ upc: "012345678905" });
  });

  it("mevcut alanlar bozulmadı (rankScore, sourceKeyword saklanmaz)", () => {
    const r = parse({ projectedProfit: 10, soldCount: 7, sourceKeyword: "fan" });
    expect(r.success).toBe(true);
    if (!r.success) return;
    const data = buildDepotData(r.data) as Record<string, unknown>;
    expect(Math.floor(data.rankScore as number)).toBe(1); // son 30 gün bilinmiyor → 1 satış
    expect(data).not.toHaveProperty("sourceKeyword");
  });
});

describe("depotRankScore: çok satan önce", () => {
  const score = (over: Record<string, unknown>) => {
    const r = parse({ projectedProfit: 5, soldCount: 5, ...over });
    if (!r.success) throw new Error("şema");
    return buildDepotData(r.data).rankScore;
  };
  it("az kârlı ama çok satan, çok kârlı ama az satanın önüne geçer", () => {
    expect(score({ recentSold: 14, projectedProfit: 5 })).toBeGreaterThan(score({ recentSold: 13, projectedProfit: 900 }));
  });
  it("ömür boyu sayaç değil son 30 gün belirler; eşitlikte kâr değil son satış tarihi", () => {
    expect(score({ recentSold: 2, soldCount: 2 })).toBeGreaterThan(score({ recentSold: 1, soldCount: 5000 }));
    expect(score({ recentSold: 3, projectedProfit: 6, lastSoldAt: "2026-12-28T00:00:00Z" })).toBeGreaterThan(
      score({ recentSold: 3, projectedProfit: 90, lastSoldAt: "2026-12-10T00:00:00Z" })
    );
    expect(score({ recentSold: 3, lastSoldAt: "2026-12-28T00:00:00Z" })).toBeLessThan(score({ recentSold: 4 }));
  });
  it("30 günlük satış eşit ya da bilinmiyorsa toplamda çok satan öne geçer; tarihin bilinmemesi sona atmaz", () => {
    const tek = score({ soldCount: 1, lastSoldAt: "2026-12-28T00:00:00Z" });
    expect(score({ soldCount: 36, lastSoldAt: undefined })).toBeGreaterThan(tek);
    expect(score({ soldCount: 2, lastSoldAt: undefined })).toBeGreaterThan(tek);
    expect(score({ soldCount: 97 })).toBeGreaterThan(score({ soldCount: 36, lastSoldAt: "2026-12-28T00:00:00Z" }));
  });
  it("kâr ya da satış yoksa 0", () => {
    expect(score({ projectedProfit: -1, recentSold: 9 })).toBe(0);
    expect(score({ soldCount: 0 })).toBe(0);
  });
});

describe("isSaleProven: depoya yalnız satışı kanıtlı ürün girer", () => {
  it("MIN_SOLD_COUNT 1'dir", () => {
    expect(MIN_SOLD_COUNT).toBe(1);
  });
  it.each([
    [null, false],
    [undefined, false],
    [0, false],
    [1, true],
    [500, true],
  ])("soldCount=%s → %s", (soldCount, expected) => {
    expect(isSaleProven({ soldCount })).toBe(expected);
  });
  it("soldCount alanı hiç yoksa false", () => {
    expect(isSaleProven({})).toBe(false);
  });
  it("sayı olmayan / NaN / negatif değer false", () => {
    expect(isSaleProven({ soldCount: Number.NaN })).toBe(false);
    expect(isSaleProven({ soldCount: -3 })).toBe(false);
    expect(isSaleProven({ soldCount: "5" as unknown as number })).toBe(false);
  });
});
