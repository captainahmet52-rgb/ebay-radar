import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({ auth: vi.fn(), findFirst: vi.fn(), update: vi.fn(), findUnique: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: m.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  etsyStore: { findFirst: m.findFirst, update: m.update }, etsyCatalogPrice: { findUnique: m.findUnique, count: m.count },
} }));

import { PATCH } from "@/app/api/etsy/stores/[id]/route";
import { ETSY_MIXED_SUBCATEGORY, findCatalogCategory, isValidCatalogPair } from "@/lib/etsy-catalog";
import { suggestEtsyImagePrompts } from "@/lib/etsy/image-prompts";
import { selectableTypes, storeSelectionLabel } from "@/lib/etsy/store-selection";

describe("Etsy mağaza ürün seçimi", () => {
  it("seçim etiketini ürün sayısına göre üretir", () => {
    expect(storeSelectionLabel("Anahtarlık")).toBe("Anahtarlık");
    expect(storeSelectionLabel(ETSY_MIXED_SUBCATEGORY, [])).toBe("Hepsi karışık");
    expect(storeSelectionLabel(ETSY_MIXED_SUBCATEGORY, ["A", "B"])).toBe("2 ürün karışık");
    expect(storeSelectionLabel(null)).toBe("");
  });

  it("seçilen ürünleri katalogla kesiştirir", () => {
    expect(selectableTypes("Crochet", ["Anahtarlık", "Yanlış ürün"])).toEqual(["Anahtarlık"]);
  });

  it("karışık Crochet seçimini kabul eder, Digital seçimini reddeder", () => {
    expect(isValidCatalogPair("Crochet", ETSY_MIXED_SUBCATEGORY)).toBe(true);
    expect(isValidCatalogPair("Digital", ETSY_MIXED_SUBCATEGORY)).toBe(false);
  });
});

describe("Etsy mağazasında ürün değiştirme", () => {
  const nextRunAt = new Date("2026-12-23T16:39:00Z");
  const store = {
    id: "s1", userId: "u1", name: "Mağaza", category: "3D", subCategory: "3D anahtarlık", productTypes: [] as string[], currency: "TRY", status: "active",
    paymentStatus: "paid", planExpiresAt: null, automationActive: true, nextRunAt, imagePrompts: ["eski tarif"], createdAt: nextRunAt, updatedAt: nextRunAt,
  };
  const other = findCatalogCategory("3D")!.subCategories.find((name) => name !== store.subCategory)!;
  const patch = (body: unknown) => PATCH(
    new NextRequest("http://localhost/api/etsy/stores/s1", { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "s1" }) },
  );
  const saved = () => m.update.mock.calls[0][0].data;

  beforeEach(() => {
    vi.clearAllMocks();
    m.auth.mockResolvedValue({ user: { id: "u1" } });
    m.findFirst.mockResolvedValue(store);
    m.findUnique.mockResolvedValue({ active: true, priceTry: 300, priceUsd: 10, referenceImage: "/media/x.jpg" });
    m.count.mockResolvedValue(2);
    m.update.mockImplementation(async ({ data }) => ({ ...store, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) }));
  });

  it("başkasının mağazasını değiştirmez", async () => {
    m.findFirst.mockResolvedValue(null);
    expect((await patch({ category: "3D", sub_category: other, product_types: [] })).status).toBe(404);
    expect(m.findFirst).toHaveBeenCalledWith({ where: { id: "s1", userId: "u1" } });
    expect(m.update).not.toHaveBeenCalled();
  });

  it("ödenmiş mağazada ürün değişince otomatik üretim durmaz, tarifler yenilenir", async () => {
    expect((await patch({ category: "3D", sub_category: other, product_types: [] })).status).toBe(200);
    expect(saved()).toMatchObject({ subCategory: other, productTypes: [], automationActive: true, nextRunAt });
    expect(saved().imagePrompts).toEqual(suggestEtsyImagePrompts("3D", other, 10));
  });

  it("ödenmemiş veya süresi dolmuş mağazada üretimi açmaz", async () => {
    for (const override of [{ paymentStatus: "pending" }, { planExpiresAt: new Date(0) }]) {
      m.update.mockClear();
      m.findFirst.mockResolvedValue({ ...store, ...override });
      await patch({ sub_category: other });
      expect(saved()).toMatchObject({ automationActive: false, nextRunAt: null });
    }
  });

  it("fiyatı hazır olmayan ürünü reddeder", async () => {
    m.findUnique.mockResolvedValue({ active: false, priceTry: 300, priceUsd: 10, referenceImage: "/media/x.jpg" });
    expect((await patch({ sub_category: other })).status).toBe(409);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("seçtiklerim karışık: yalnız seçilenleri kaydeder", async () => {
    const chosen = [store.subCategory, other];
    expect((await patch({ category: "3D", sub_category: ETSY_MIXED_SUBCATEGORY, product_types: [...chosen, other] })).status).toBe(200);
    expect(saved()).toMatchObject({ productTypes: chosen, imagePrompts: [], automationActive: true });
    expect(m.count.mock.calls[0][0].where.subCategory.in.toSorted()).toEqual(chosen.toSorted());
  });

  it("başka kategorinin ürününü reddeder", async () => {
    expect((await patch({ category: "3D", sub_category: ETSY_MIXED_SUBCATEGORY, product_types: ["Amigurumi"] })).status).toBe(400);
    expect(m.update).not.toHaveBeenCalled();
  });

  it("aynı seçim ve ad değişikliği tarifleri ve üretim saatini bozmaz", async () => {
    await patch({ name: "Yeni ad", category: "3D", sub_category: store.subCategory, product_types: [] });
    expect(saved()).not.toHaveProperty("imagePrompts");
    expect(saved()).not.toHaveProperty("nextRunAt");
    expect(saved()).not.toHaveProperty("automationActive");
  });
});
