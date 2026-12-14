import { describe, it, expect } from "vitest";
import {
  collectEligible,
  selectSeedProducts,
  toDepotCreateData,
  clampSeedLimit,
  SEED_DEFAULT_LIMIT,
  SEED_MAX_LIMIT,
  type SeedScanRow,
} from "@/lib/depot-seed";

const item = (over: Record<string, unknown> = {}) => ({
  asin: "B0AAAAAAA1",
  title: "Portable Neck Fan Rechargeable",
  price: 25,
  rating: 4.5,
  reviews: 200,
  sponsored: false,
  imageUrl: "https://m.media-amazon.com/images/I/x.jpg",
  ...over,
});

const row = (items: unknown[], market = "US"): SeedScanRow => ({ value: "neck fan", market, result: { items } });
const none = new Set<string>();

function eligibleAsins(items: unknown[]) {
  return collectEligible([row(items)]).eligible.map((c) => c.asin);
}

describe("depot seed: seçim filtreleri", () => {
  it("geçerli ürünü alır", () => {
    expect(eligibleAsins([item()])).toEqual(["B0AAAAAAA1"]);
  });

  it("sponsorlu ürünü eler", () => {
    expect(eligibleAsins([item({ sponsored: true })])).toEqual([]);
  });

  it("puanı 4.0'ın altındakini eler, 4.0'ı alır", () => {
    expect(eligibleAsins([item({ rating: 3.9 })])).toEqual([]);
    expect(eligibleAsins([item({ rating: 4.0 })])).toEqual(["B0AAAAAAA1"]);
  });

  it("yorumu 50'nin altındakini eler, 50'yi alır", () => {
    expect(eligibleAsins([item({ reviews: 49 })])).toEqual([]);
    expect(eligibleAsins([item({ reviews: 50 })])).toEqual(["B0AAAAAAA1"]);
  });

  it("fiyat bandı dışını eler (8-150 dahil)", () => {
    expect(eligibleAsins([item({ price: 7.99 })])).toEqual([]);
    expect(eligibleAsins([item({ price: 150.01 })])).toEqual([]);
    expect(eligibleAsins([item({ price: 8 })])).toEqual(["B0AAAAAAA1"]);
    expect(eligibleAsins([item({ price: 150 })])).toEqual(["B0AAAAAAA1"]);
    expect(eligibleAsins([item({ price: 0 })])).toEqual([]);
    expect(eligibleAsins([item({ price: -5 })])).toEqual([]);
  });

  it("bozuk ASIN'i eler", () => {
    expect(eligibleAsins([item({ asin: "SHORT" }), item({ asin: "b0aaaa-aa1" }), item({ asin: "" })])).toEqual([]);
  });

  it("boş başlığı eler", () => {
    expect(eligibleAsins([item({ title: "   " })])).toEqual([]);
  });

  it("bozuk JSON satırı diğerlerini düşürmez", () => {
    const rows: SeedScanRow[] = [
      { value: "a", market: "US", result: null },
      { value: "b", market: "US", result: "garbage" },
      { value: "c", market: "US", result: { items: "nope" } },
      { value: "d", market: "US", result: { items: [null, 5, "x", { asin: 1 }, item()] } },
    ];
    const { eligible, candidateItems } = collectEligible(rows);
    expect(eligible.map((c) => c.asin)).toEqual(["B0AAAAAAA1"]);
    expect(candidateItems).toBe(5);
  });

  it("market yalnız US/UK; diğerleri atlanır", () => {
    const rows = [row([item()], "DE"), row([item({ asin: "B0AAAAAAA2" })], "uk")];
    const { eligible } = collectEligible(rows);
    expect(eligible.map((c) => [c.asin, c.market])).toEqual([["B0AAAAAAA2", "UK"]]);
  });

  it("imageUrl yalnız geçerli http(s) ise korunur", () => {
    const rows = [
      row([
        item({ asin: "B0AAAAAAA1", imageUrl: "javascript:alert(1)" }),
        item({ asin: "B0AAAAAAA2", imageUrl: "not a url" }),
        item({ asin: "B0AAAAAAA3", imageUrl: undefined }),
        item({ asin: "B0AAAAAAA4", imageUrl: "http://x.test/a.jpg" }),
      ]),
    ];
    const byAsin = new Map(collectEligible(rows).eligible.map((c) => [c.asin, c.imageUrl]));
    expect(byAsin.get("B0AAAAAAA1")).toBeNull();
    expect(byAsin.get("B0AAAAAAA2")).toBeNull();
    expect(byAsin.get("B0AAAAAAA3")).toBeNull();
    expect(byAsin.get("B0AAAAAAA4")).toBe("http://x.test/a.jpg");
  });
});

describe("depot seed: tekilleştirme, sıralama, sınır", () => {
  it("aynı ASIN satırlar arasında en çok yorumlu kalır", () => {
    const rows = [row([item({ reviews: 100 })]), row([item({ reviews: 900 })], "UK"), row([item({ reviews: 300 })])];
    const { eligible } = collectEligible(rows);
    expect(eligible).toHaveLength(1);
    expect(eligible[0].reviews).toBe(900);
    expect(eligible[0].market).toBe("UK");
  });

  it("yorum azalan, eşitse puan azalan sıralar ve limit uygular", () => {
    const rows = [
      row([
        item({ asin: "B0AAAAAAA1", reviews: 100, rating: 4.2 }),
        item({ asin: "B0AAAAAAA2", reviews: 500, rating: 4.1 }),
        item({ asin: "B0AAAAAAA3", reviews: 100, rating: 4.8 }),
        item({ asin: "B0AAAAAAA4", reviews: 60, rating: 5 }),
      ]),
    ];
    const all = selectSeedProducts(rows, { existingAsins: none });
    expect(all.selected.map((c) => c.asin)).toEqual(["B0AAAAAAA2", "B0AAAAAAA3", "B0AAAAAAA1", "B0AAAAAAA4"]);
    const capped = selectSeedProducts(rows, { existingAsins: none, limit: 2 });
    expect(capped.selected.map((c) => c.asin)).toEqual(["B0AAAAAAA2", "B0AAAAAAA3"]);
    expect(capped.counts.wouldCreate).toBe(2);
    expect(capped.counts.eligible).toBe(4);
  });

  it("limit varsayılan/üst sınırı", () => {
    expect(clampSeedLimit(undefined)).toBe(SEED_DEFAULT_LIMIT);
    expect(clampSeedLimit(99999)).toBe(SEED_MAX_LIMIT);
    expect(clampSeedLimit(0)).toBe(1);
  });

  it("depoda olan ASIN'i atlar ve sayar", () => {
    const rows = [row([item({ asin: "B0AAAAAAA1" }), item({ asin: "B0AAAAAAA2" })])];
    const r = selectSeedProducts(rows, { existingAsins: new Set(["B0AAAAAAA1"]) });
    expect(r.selected.map((c) => c.asin)).toEqual(["B0AAAAAAA2"]);
    expect(r.counts).toMatchObject({ scannedRows: 1, candidateItems: 2, eligible: 2, alreadyInDepot: 1, wouldCreate: 1 });
  });
});

describe("depot seed: VeRO", () => {
  it("başlıkta ayırt edici marka geçen ürünü eler", () => {
    const rows = [
      row([
        item({ asin: "B0AAAAAAA1", title: "LEGO Classic Brick Box 500 pcs" }),
        item({ asin: "B0AAAAAAA2", title: "Generic Brick Set for Kids" }),
      ]),
    ];
    const r = selectSeedProducts(rows, { existingAsins: none });
    expect(r.selected.map((c) => c.asin)).toEqual(["B0AAAAAAA2"]);
    expect(r.counts.veroSkipped).toBe(1);
  });

  it("Amazon'un kendi markaları (Basics/Essentials) elenir; 'for Amazon Echo' başlığı elenmez", () => {
    const rows = [
      row([
        item({ asin: "B0AAAAAAA1", title: "Amazon Essentials Men's Fleece Pullover Hoodie" }),
        item({ asin: "B0AAAAAAA2", title: "Amazon Basics Collapsible Fabric Storage Cubes, 6-Pack" }),
        item({ asin: "B0AAAAAAA3", title: "Wall Mount Stand Holder for Amazon Echo Dot" }),
      ]),
    ];
    const r = selectSeedProducts(rows, { existingAsins: none });
    expect(r.selected.map((c) => c.asin)).toEqual(["B0AAAAAAA3"]);
    expect(r.counts.veroSkipped).toBe(2);
  });

  it("titleMatch=false markalar başlıkta tek başına engel değil (elma sirkesi)", () => {
    const rows = [row([item({ title: "Apple Cider Vinegar Gummies" })])];
    expect(selectSeedProducts(rows, { existingAsins: none }).selected).toHaveLength(1);
  });

  it("admin'in eklediği marka listesi uygulanır; taklit ifadesi engellenir", () => {
    const rows = [
      row([
        item({ asin: "B0AAAAAAA1", title: "Zorbo Desk Lamp" }),
        item({ asin: "B0AAAAAAA2", title: "Designer Bag dupe style" }),
      ]),
    ];
    const r = selectSeedProducts(rows, { existingAsins: none, brands: [{ name: "Zorbo", titleMatch: true }] });
    expect(r.selected).toHaveLength(0);
    expect(r.counts.veroSkipped).toBe(2);
  });
});

describe("depot seed: DepotProduct verisi", () => {
  it("fiyat/pazar/görsel eşlenir; satış kanıtı alanları set edilmez", () => {
    const [c] = collectEligible([row([item({ price: 19.99 })], "UK")]).eligible;
    const d = toDepotCreateData(c);
    expect(d).toMatchObject({
      asin: "B0AAAAAAA1",
      title: "Portable Neck Fan Rechargeable",
      amazonMarket: "UK",
      amazonPrice: 19.99,
      imageUrl: "https://m.media-amazon.com/images/I/x.jpg",
      rankScore: 0,
    });
    expect(d.soldCount).toBeUndefined();
    expect(d.lastSoldAt).toBeUndefined();
    expect(d.competitorPrice).toBeUndefined();
    expect(d.competitorItemId).toBeUndefined();
    expect(d.category).toBeUndefined();
  });
});
