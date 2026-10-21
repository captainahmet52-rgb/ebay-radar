import { describe, test, expect } from "vitest";
import {
  CJ_LOW_STOCK_QTY,
  SOURCE_SWITCH_MAX_PRICE_RISE,
  shipFromCandidates,
  isCjDataFresh,
  maxDeliveryDays,
  chooseShopifySource,
  findVariant,
  isCjSuccess,
  pickBestCjSupplier,
  mapSourcingStatus,
  pickCheapestFreight,
  stockStatusFromQty,
  variantStockByCountry,
} from "@/lib/cj/logic";

describe("isCjSuccess", () => {
  test("CJ iki farklı başarı zarfı kullanıyor — ikisi de başarı", () => {
    expect(isCjSuccess({ code: 200, result: true })).toBe(true);
    expect(isCjSuccess({ code: 0, success: true })).toBe(true); // sourcing uçları
  });
  test("hata zarfı başarı değil", () => {
    expect(isCjSuccess({ code: 1600100, result: false })).toBe(false);
    expect(isCjSuccess(null)).toBe(false);
  });
});

describe("mapSourcingStatus", () => {
  test("3 = bulundu, 5 = bulunamadı, diğerleri bekliyor", () => {
    expect(mapSourcingStatus("3")).toBe("found");
    expect(mapSourcingStatus("5")).toBe("failed");
    expect(mapSourcingStatus("1")).toBe("pending");
    expect(mapSourcingStatus(null)).toBe("pending");
  });
});

describe("variantStockByCountry", () => {
  // CJ belgesindeki getInventoryByPid örneğinin şekli
  const data = {
    inventories: [{ countryCode: "US", totalInventoryNum: 264 }],
    variantInventories: [
      {
        vid: "V1",
        inventory: [
          { countryCode: "CN", totalInventory: 10044 },
          { countryCode: "US", totalInventory: 12 },
        ],
      },
      { vid: "V2", inventory: [{ countryCode: "CN", totalInventory: 0 }] },
    ],
  };

  test("varyantın depo bazında stoğu", () => {
    expect(variantStockByCountry(data, "V1")).toEqual({ CN: 10044, US: 12 });
    expect(variantStockByCountry(data, "V2")).toEqual({ CN: 0 });
  });

  test("varyant yoksa / veri bozuksa boş", () => {
    expect(variantStockByCountry(data, "YOK")).toEqual({});
    expect(variantStockByCountry(null, "V1")).toEqual({});
  });
});

describe("shipFromCandidates", () => {
  test("ABD deposunda yeterli stok varsa önce ABD (hızlı kargo)", () => {
    expect(shipFromCandidates({ CN: 5000, US: 30 })[0]).toEqual({ country: "US", qty: 30 });
  });
  test("ABD'de 1 adet, Çin'de bol stok varsa önce Çin (ürün az stok diye düşmesin)", () => {
    expect(shipFromCandidates({ CN: 500, US: 1 })).toEqual([
      { country: "CN", qty: 500 },
      { country: "US", qty: 1 },
    ]);
  });
  test("ABD'de yoksa Çin'den", () => {
    expect(shipFromCandidates({ CN: 5000, US: 0 })).toEqual([{ country: "CN", qty: 5000 }]);
  });
  test("hiçbir depoda yoksa boş", () => {
    expect(shipFromCandidates({ CN: 0 })).toEqual([]);
    expect(shipFromCandidates({})).toEqual([]);
  });
});

describe("pickCheapestFreight", () => {
  test("en ucuz geçerli kargo seçilir", () => {
    const opts = [
      { logisticName: "CJPacket", logisticPrice: 6.2, logisticAging: "7-12" },
      { logisticName: "USPS+", logisticPrice: 4.71, logisticAging: "2-5" },
      { logisticName: "Bozuk", logisticPrice: Number.NaN, logisticAging: "1-2" },
    ];
    expect(pickCheapestFreight(opts)).toEqual({ logisticName: "USPS+", priceUsd: 4.71, aging: "2-5" });
  });
  test("20 günden hızlı seçenek varsa 30-60 günlük ucuz kargo seçilmez", () => {
    const opts = [
      { logisticName: "Yavaş", logisticPrice: 1.2, logisticAging: "30-60" },
      { logisticName: "CJPacket", logisticPrice: 4.1, logisticAging: "8-15" },
    ];
    expect(pickCheapestFreight(opts)?.logisticName).toBe("CJPacket");
    expect(pickCheapestFreight([opts[0]])?.logisticName).toBe("Yavaş");
    expect(maxDeliveryDays("7-12")).toBe(12);
    expect(maxDeliveryDays(undefined)).toBeNull();
  });

  test("seçenek yoksa null (kargo yoksa ürün gönderilemez)", () => {
    expect(pickCheapestFreight([])).toBeNull();
  });
});

describe("stockStatusFromQty", () => {
  test("0 = yok, az = low, bol = in_stock", () => {
    expect(stockStatusFromQty(0)).toBe("out");
    expect(stockStatusFromQty(CJ_LOW_STOCK_QTY - 1)).toBe("low");
    expect(stockStatusFromQty(CJ_LOW_STOCK_QTY)).toBe("in_stock");
  });
});

describe("findVariant", () => {
  const variants = [
    { vid: "A", variantSku: "CJ-1-RED", variantSellPrice: 3 },
    { vid: "B", variantSku: "CJ-1-BLUE", variantSellPrice: 4 },
  ];
  test("sourcing'in döndürdüğü SKU ile varyant bulunur", () => {
    expect(findVariant(variants, { sku: "CJ-1-BLUE" })?.vid).toBe("B");
    expect(findVariant(variants, { vid: "A" })?.vid).toBe("A");
  });
  test("SKU yoksa ve tek varyant varsa o kullanılır", () => {
    expect(findVariant([variants[0]], { sku: null })?.vid).toBe("A");
    expect(findVariant(variants, { sku: null })).toBeNull();
  });
});

describe("chooseShopifySource — yedek tedarikçi kararı", () => {
  const aliOk = { listingQty: 2, totalCostUsd: 10 };
  const aliOut = { listingQty: 0, totalCostUsd: 10 };
  const cjOk = { supplierId: "s1", listingQty: 2, totalCostUsd: 10.5 };

  test("CJ stokta ve maliyeti yakınsa CJ tercih edilir (otomatik sipariş + güvenilir stok)", () => {
    expect(chooseShopifySource(aliOk, cjOk, 20)).toEqual({ source: "cj", supplierId: "s1", totalCostUsd: 10.5 });
  });

  test("CJ belirgin pahalıysa AliExpress kalır", () => {
    expect(chooseShopifySource(aliOk, { ...cjOk, totalCostUsd: 14 }, 20)).toEqual({
      source: "aliexpress",
      supplierId: null,
      totalCostUsd: 10,
    });
  });

  test("AliExpress tükendi, CJ stokta → satış durmaz, CJ'ye geçilir", () => {
    expect(chooseShopifySource(aliOut, { ...cjOk, totalCostUsd: 11 }, 20)).toMatchObject({ source: "cj", supplierId: "s1" });
  });

  test("tükenince geçiş fiyatı çok artıracaksa geçilmez — ürün durur (sahibin kuralı: kâr düşüyorsa sor)", () => {
    expect(chooseShopifySource(aliOut, { ...cjOk, totalCostUsd: 30 }, 20)).toEqual({
      source: "none",
      supplierId: null,
      totalCostUsd: null,
      reason: "price_rise",
    });
    expect(SOURCE_SWITCH_MAX_PRICE_RISE).toBeGreaterThan(0);
  });

  test("henüz satış fiyatı yoksa (ilk yükleme) fiyat artışı kontrolü yapılmaz", () => {
    expect(chooseShopifySource(aliOut, { ...cjOk, totalCostUsd: 30 }, null)).toMatchObject({ source: "cj" });
  });

  test("ikisi de tükendiyse ürün durur", () => {
    expect(chooseShopifySource(aliOut, { ...cjOk, listingQty: 0 }, 20)).toEqual({
      source: "none",
      supplierId: null,
      totalCostUsd: null,
      reason: "out_of_stock",
    });
    expect(chooseShopifySource(aliOut, null, 20)).toMatchObject({ source: "none" });
  });
});

describe("isCjDataFresh", () => {
  const now = new Date("2026-10-21T12:00:00Z");
  test("12 saatten taze ve hatasız veri güvenilir", () => {
    expect(isCjDataFresh(new Date("2026-10-21T06:00:00Z"), null, now)).toBe(true);
  });
  test("eski, hiç kontrol edilmemiş ya da hatalı veri güvenilmez (oversell olmasın)", () => {
    expect(isCjDataFresh(new Date("2026-10-20T20:00:00Z"), null, now)).toBe(false);
    expect(isCjDataFresh(null, null, now)).toBe(false);
    expect(isCjDataFresh(new Date("2026-10-21T11:00:00Z"), "CJ hatası", now)).toBe(false);
  });
});

describe("pickBestCjSupplier", () => {
  test("satılabilenler arasında en ucuzu", () => {
    const list = [
      { id: "a", listingQty: 2, totalCostUsd: 12 },
      { id: "b", listingQty: 0, totalCostUsd: 5 },
      { id: "c", listingQty: 1, totalCostUsd: 9 },
    ];
    expect(pickBestCjSupplier(list)?.id).toBe("c");
    expect(pickBestCjSupplier([list[1]])).toBeNull();
  });
});
