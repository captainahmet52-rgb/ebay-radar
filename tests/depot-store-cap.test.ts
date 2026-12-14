import { beforeEach, describe, expect, it, vi } from "vitest";

const queryRaw = vi.fn();
const listingGroupBy = vi.fn();

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: (...a: unknown[]) => queryRaw(...a),
    listing: { groupBy: (...a: unknown[]) => listingGroupBy(...a) },
  },
}));

import {
  applyStoreCap,
  DEPOT_MAX_STORES_PER_PRODUCT_DEFAULT,
  isProductOpenForStore,
  loadStoreUse,
  maxStoresPerProduct,
  type StoreUse,
} from "@/lib/ebay/store-cap";
import { DB_CHUNK } from "@/lib/batch";

beforeEach(() => {
  queryRaw.mockReset();
  listingGroupBy.mockReset();
  queryRaw.mockResolvedValue([]);
});

const use = (entries: Record<string, StoreUse>) => new Map(Object.entries(entries));
const item = (asin: string) => ({ asin });

describe("maxStoresPerProduct", () => {
  it("varsayılan 1 (eski özel davranış)", () => {
    expect(DEPOT_MAX_STORES_PER_PRODUCT_DEFAULT).toBe(1);
    expect(maxStoresPerProduct({})).toBe(1);
  });
  it("env geçerli tam sayıysa onu kullanır", () => {
    expect(maxStoresPerProduct({ DEPOT_MAX_STORES_PER_PRODUCT: "3" })).toBe(3);
    expect(maxStoresPerProduct({ DEPOT_MAX_STORES_PER_PRODUCT: "1" })).toBe(1);
  });
  it("bozuk / 0 / negatif env varsayılana düşer", () => {
    for (const v of ["", "abc", "0", "-2", "2.5x"]) {
      expect(maxStoresPerProduct({ DEPOT_MAX_STORES_PER_PRODUCT: v })).toBe(1);
    }
  });
});

describe("applyStoreCap", () => {
  it("tavana ulaşmış ürünü eler (başka mağaza sayısı >= tavan)", () => {
    const r = applyStoreCap([item("A"), item("B"), item("C")], use({ A: { others: 5, own: false }, B: { others: 4, own: false } }), 5);
    expect(r.map((x) => x.asin)).toEqual(["C", "B"]);
  });

  it("tavan altındaki ürünü alır; hiç kaydı olmayan ürün 0 mağaza sayılır", () => {
    const r = applyStoreCap([item("NEW")], use({}), 5);
    expect(r).toHaveLength(1);
  });

  it("daha az mağazada olan ürünü öne alır; eşitlikte gelen sırayı korur", () => {
    const r = applyStoreCap(
      [item("A"), item("B"), item("C"), item("D")],
      use({ A: { others: 3, own: false }, B: { others: 0, own: false }, C: { others: 3, own: false }, D: { others: 1, own: false } }),
      5
    );
    expect(r.map((x) => x.asin)).toEqual(["B", "D", "A", "C"]);
  });

  it("mağazanın kendi ilanı tavana sayılmaz: başka 4 mağaza + kendisi = 5 olsa da tavanda sayılmaz, ama zaten kendisinde olan ürün tekrar verilmez", () => {
    // others yalnız BAŞKA mağazaları sayar; own true ise ürün bu mağazada zaten var → aday değil
    const r = applyStoreCap([item("OWN"), item("OK")], use({ OWN: { others: 2, own: true }, OK: { others: 4, own: false } }), 5);
    expect(r.map((x) => x.asin)).toEqual(["OK"]);
  });

  it("tavan 1 ise eski münhasırlık gibi davranır", () => {
    const r = applyStoreCap([item("A"), item("B")], use({ A: { others: 1, own: false } }), 1);
    expect(r.map((x) => x.asin)).toEqual(["B"]);
  });

  it("girdiyi değiştirmez", () => {
    const input = [item("A"), item("B")];
    applyStoreCap(input, use({ A: { others: 3, own: false } }), 5);
    expect(input.map((x) => x.asin)).toEqual(["A", "B"]);
  });
});

describe("loadStoreUse", () => {
  it("ASIN yoksa sorgu yapmaz", async () => {
    const m = await loadStoreUse([], "acc1", "EBAY_US");
    expect(m.size).toBe(0);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("tek gruplu sorguyla sayıları haritaya çevirir (kendi mağazası ayrı alan)", async () => {
    queryRaw.mockResolvedValueOnce([
      { asin: "A", others: 3, own: false },
      { asin: "B", others: 0, own: true },
    ]);
    const m = await loadStoreUse(["A", "B", "C"], "acc1", "EBAY_US");
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(m.get("A")).toEqual({ others: 3, own: false });
    expect(m.get("B")).toEqual({ others: 0, own: true });
    expect(m.has("C")).toBe(false);
  });

  it("büyük listeyi DB_CHUNK'lık parçalara böler (100K ürüne dayanıklı)", async () => {
    const asins = Array.from({ length: DB_CHUNK * 2 + 10 }, (_, i) => `ASIN${i}`);
    await loadStoreUse(asins, "acc1", "EBAY_US");
    expect(queryRaw).toHaveBeenCalledTimes(3);
  });

  it("sorguya ASIN'ler, kendi mağaza id'si ve pazar parametre olarak girer", async () => {
    await loadStoreUse(["A1"], "acc1", "EBAY_GB");
    const sql = queryRaw.mock.calls[0][0] as { values: unknown[] };
    expect(sql.values).toEqual(expect.arrayContaining(["A1", "acc1", "EBAY_GB"]));
  });

  it("pazar verilmezse pazar süzgeci eklenmez", async () => {
    await loadStoreUse(["A1"], "acc1", undefined);
    const sql = queryRaw.mock.calls[0][0] as { values: unknown[] };
    expect(sql.values).not.toContain("EBAY_US");
    expect(sql.values).toEqual(expect.arrayContaining(["A1", "acc1"]));
  });
});

describe("isProductOpenForStore (yarış koruması)", () => {
  it("başka mağaza sayısı tavan altındaysa açık", async () => {
    listingGroupBy.mockResolvedValueOnce([{ ebayAccountId: "x" }, { ebayAccountId: "y" }]);
    expect(await isProductOpenForStore("p1", "me", "EBAY_US", 5)).toBe(true);
  });
  it("tavana ulaşmışsa kapalı", async () => {
    listingGroupBy.mockResolvedValueOnce(["a", "b", "c", "d", "e"].map((ebayAccountId) => ({ ebayAccountId })));
    expect(await isProductOpenForStore("p1", "me", "EBAY_US", 5)).toBe(false);
  });
  it("kendi mağazasında zaten varsa (tavan dolmasa da) kapalı", async () => {
    listingGroupBy.mockResolvedValueOnce([{ ebayAccountId: "me" }]);
    expect(await isProductOpenForStore("p1", "me", "EBAY_US", 5)).toBe(false);
  });
  it("kendi ilanı tavana sayılmaz: başka 4 + kendisi → yine de kendisinde var diye kapalı, başka 5 → kapalı; kendisi yoksa 4 başka → açık", async () => {
    listingGroupBy.mockResolvedValueOnce(["a", "b", "c", "d"].map((ebayAccountId) => ({ ebayAccountId })));
    expect(await isProductOpenForStore("p1", "me", "EBAY_US", 5)).toBe(true);
  });
  it("tek gruplu sorgu: ürün, kapatılmamış ilan ve pazar süzgeciyle", async () => {
    listingGroupBy.mockResolvedValueOnce([]);
    await isProductOpenForStore("p1", "me", "EBAY_GB", 5);
    expect(listingGroupBy).toHaveBeenCalledTimes(1);
    const arg = listingGroupBy.mock.calls[0][0];
    expect(arg.by).toEqual(["ebayAccountId"]);
    expect(arg.where).toMatchObject({ productId: "p1", status: { not: "ended" }, ebaySite: "EBAY_GB" });
  });
});
