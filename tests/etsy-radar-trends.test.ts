import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn(), groupBy: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { etsyRadarListing: { findMany: m.findMany, groupBy: m.groupBy } } }));
vi.mock("@/lib/ebay/vero", async (original) => ({ ...(await original<typeof import("@/lib/ebay/vero")>()), loadVeroBrands: vi.fn().mockResolvedValue([]) }));

import { ETSY_PRODUCT_PROMPTS } from "@/lib/etsy/product-prompts";
import { ETSY_SIMPLE_MANUFACTURING_GUIDANCE } from "@/lib/etsy/manufacturing-guidance";
import { productTypeWeights, topSellerHint, topSellerTitles } from "@/lib/etsy/radar-trends";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("topSellerTitles", () => {
  it("film göndermesini ve fotoğraftan yapılan ürünü örnek almaz", async () => {
    m.findMany.mockResolvedValue([
      { title: "Argonath Bookends Lord of the Rings", shopName: "A" },
      { title: "Space Warrior Inspired Bookend", shopName: "B" },
      { title: "Custom Gnome From Your Photo", shopName: "C" },
      { title: "Black Cat Bookend", shopName: "D" },
    ]);
    await expect(topSellerTitles("3D", "Kitap desteği")).resolves.toEqual(["Black Cat Bookend"]);
  });

  it("marka riskli ürünü ve aynı mağazanın ikinci ürününü almaz, başlığı temizler", async () => {
    m.findMany.mockResolvedValue([
      { title: "Project Hail Mary Rocky Keychain", shopName: "A" },
      { title: "Personalized Pet Keychain | 3D Printed\n\"Gift\"", shopName: "B" },
      { title: "Second Item Of Same Shop", shopName: "B" },
      { title: "Frog Couple Keychain Set", shopName: "C" },
    ]);
    await expect(topSellerTitles("3D", "3D anahtarlık")).resolves.toEqual(["Personalized Pet Keychain 3D Printed Gift", "Frog Couple Keychain Set"]);
    expect(m.findMany.mock.calls[0][0].where).toMatchObject({ category: "3D", subCategory: "3D anahtarlık", isAd: false });
  });

  it("en fazla 8 başlık döner; veritabanı hatası üretimi durdurmaz", async () => {
    m.findMany.mockResolvedValueOnce(Array.from({ length: 40 }, (_, i) => ({ title: `Garden Gnome Design ${i}`, shopName: `s${i}` })));
    expect(await topSellerTitles("3D", "Bahçe cücesi")).toHaveLength(8);
    m.findMany.mockRejectedValueOnce(new Error("db"));
    expect(await topSellerTitles("3D", "Bahçe cücesi")).toEqual([]);
  });
});

describe("topSellerHint", () => {
  it("çok satan yoksa istem değişmez", () => expect(topSellerHint([])).toBe(""));

  it("en uzun hâlinde bile üretim kuralları 3000 karaktere sığar", () => {
    const longestDetail = Math.max(...Object.values(ETSY_PRODUCT_PROMPTS).flatMap((types) => Object.values(types).map((p) =>
      p.detail.includes(ETSY_SIMPLE_MANUFACTURING_GUIDANCE) ? p.detail.length : p.detail.length + 1 + ETSY_SIMPLE_MANUFACTURING_GUIDANCE.length)));
    const hint = topSellerHint(Array.from({ length: 8 }, () => "x".repeat(90)));
    // 25 eRank kelimesi (ort. 30 karakter) + açıklaması ≈ 950
    expect(longestDetail + hint.length + 950).toBeLessThanOrEqual(3000);
  });
});

describe("productTypeWeights", () => {
  it("çok satan sayısı kadar ağırlık verir, en fazla 5; hata olursa boş döner", async () => {
    m.groupBy.mockResolvedValueOnce([{ subCategory: "Kumbara", _count: { _all: 2 } }, { subCategory: "Madalya askısı", _count: { _all: 18 } }]);
    expect(Object.fromEntries(await productTypeWeights("3D"))).toEqual({ Kumbara: 3, "Madalya askısı": 5 });
    m.groupBy.mockRejectedValueOnce(new Error("db"));
    expect((await productTypeWeights("3D")).size).toBe(0);
  });
});
