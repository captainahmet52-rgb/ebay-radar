import { describe, expect, it } from "vitest";
import {
  dailyTargetView,
  daysLeftInMonth,
  ebaySiteForSourceMarket,
  examplePriceLineTr,
  heroStatusTr,
  lastRunTr,
  listingStatusTr,
  monthlyLimitUsage,
  needsHourPicker,
  scheduleTempoTr,
  sourceMarketForEbaySite,
} from "@/lib/auto-upload-view";

describe("depot view helpers", () => {
  it("counts the current day through the last day of the local month", () => {
    expect(daysLeftInMonth(new Date(2026, 0, 1))).toBe(31);
    expect(daysLeftInMonth(new Date(2026, 0, 31))).toBe(1);
    expect(daysLeftInMonth(new Date(2026, 1, 1))).toBe(28);
    expect(daysLeftInMonth(new Date(2024, 1, 1))).toBe(29);
  });

  it("translates known listing statuses and preserves unknown values", () => {
    expect(listingStatusTr("active")).toBe("Yayında");
    expect(listingStatusTr("pending_approval")).toBe("Onay bekliyor");
    expect(listingStatusTr("custom_status")).toBe("custom_status");
  });
});
import { ebayPriceForAmazon } from "@/lib/ebay/upload-strategy";
import { EBAY_MARKETPLACES } from "@/lib/ebay-markets";

const RAN_AT = "2026-12-15T06:00:00.000Z"; // Türkiye saati 09:00

describe("scheduleTempoTr", () => {
  it("saatlik sıklıkları 'N saatte bir' diye anlatır", () => {
    expect(scheduleTempoTr("every_2h", 9)).toBe("2 saatte bir");
    expect(scheduleTempoTr("every_12h", 9)).toBe("12 saatte bir");
  });

  it("günlükte seçilen saati iki haneli yazar", () => {
    expect(scheduleTempoTr("daily", 9)).toBe("her gün 09:00'da");
    expect(scheduleTempoTr("daily", 21)).toBe("her gün 21:00'da");
  });

  it("haftalıkta saat civarı der", () => {
    expect(scheduleTempoTr("weekly", 7)).toBe("haftada bir (07:00 civarı)");
  });

  it("elle modda ve bilinmeyen değerde null döner", () => {
    expect(scheduleTempoTr("manual", 9)).toBeNull();
    expect(scheduleTempoTr("bogus", 9)).toBeNull();
  });
});

describe("needsHourPicker", () => {
  it("yalnız günlük ve haftalıkta saat seçtirir", () => {
    expect(needsHourPicker("daily")).toBe(true);
    expect(needsHourPicker("weekly")).toBe(true);
    expect(needsHourPicker("every_4h")).toBe(false);
    expect(needsHourPicker("manual")).toBe(false);
  });
});

describe("lastRunTr", () => {
  it("hiç çalışmamışsa bunu söyler", () => {
    expect(lastRunTr(null)).toBe("Henüz çalışmadı.");
  });

  it("yüklenen ürün sayısını gösterir", () => {
    const text = lastRunTr({ status: "success", productsUploaded: 8, ranAt: RAN_AT });
    expect(text).toContain("09:00");
    expect(text).toContain("8 ürün yüklendi");
  });

  it("ürün yüklenmediyse bunu açıkça yazar, başarı iddia etmez", () => {
    const text = lastRunTr({ status: "partial", productsUploaded: 0, ranAt: RAN_AT });
    expect(text).toContain("yeni ürün yüklenmedi");
    expect(text).not.toContain("yüklendi");
  });

  it("hata durumunda geçmişe yönlendirir", () => {
    expect(lastRunTr({ status: "failed", productsUploaded: 0, ranAt: RAN_AT })).toContain("hata verdi");
  });
});

describe("heroStatusTr", () => {
  it("kapalıyken başlatınca ne olacağını gerçek zamanlamayla söyler", () => {
    const text = heroStatusTr({ enabled: false, schedule: "daily", hour: 9, lastRun: null });
    expect(text).toBe("Kapalı — başlatınca her gün 09:00'da depodan mağazana ürün yüklenir.");
  });

  it("açıkken tempo cümlesi + son çalışma birlikte gelir", () => {
    const text = heroStatusTr({
      enabled: true,
      schedule: "every_2h",
      hour: 9,
      lastRun: { status: "success", productsUploaded: 5, ranAt: RAN_AT },
    });
    expect(text.startsWith("Açık — 2 saatte bir depodan mağazana ürün yüklenir.")).toBe(true);
    expect(text).toContain("5 ürün yüklendi");
  });

  it("açıkken günlük tempo cümlesinin ilk harfi büyür", () => {
    const text = heroStatusTr({ enabled: true, schedule: "daily", hour: 14, lastRun: null });
    expect(text).toContain("Açık — Her gün 14:00'da");
    expect(text).toContain("Henüz çalışmadı.");
  });

  it("elle modda otomatik yükleme vaat etmez", () => {
    const on = heroStatusTr({ enabled: true, schedule: "manual", hour: 9, lastRun: null });
    const off = heroStatusTr({ enabled: false, schedule: "manual", hour: 9, lastRun: null });
    expect(on).toContain("yalnızca");
    expect(off).toContain("yalnızca");
    expect(on).not.toMatch(/her gün|saatte bir/i);
  });
});

describe("pazar eşleştirme", () => {
  it("eBay pazarından aynı ülkedeki Amazon pazarını bulur ve tersini", () => {
    expect(sourceMarketForEbaySite("EBAY_GB")).toBe("UK");
    expect(ebaySiteForSourceMarket("UK")).toBe("EBAY_GB");
    expect(sourceMarketForEbaySite("EBAY_XX")).toBeNull();
    expect(ebaySiteForSourceMarket("ZZ")).toBeNull();
  });
});

describe("examplePriceLineTr", () => {
  const base = { ebaySite: "EBAY_US", sourceMarket: "US", marginPct: 30, ebayIntlFeePct: 1.55, ebayFxFeePct: 3, crossExtraPct: 0, crossExtraFixed: 0 };

  it("gerçek fiyat motoruyla aynı sayıyı gösterir", () => {
    const expected = ebayPriceForAmazon(20, {
      marketplace: EBAY_MARKETPLACES.EBAY_US,
      commission: 0.136,
      margin: 0.3,
      extraRate: 0.0155,
      extraSourceFixed: 0,
      ebayPerSource: 1,
    }) as number;

    const line = examplePriceLineTr(base);

    expect(line).toBe(
      `20 $ ürün → ${expected.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ listelenir (eBay kesintisi dahil)`
    );
  });

  it("marj yükseldikçe listeleme fiyatı artar", () => {
    const low = examplePriceLineTr({ ...base, marginPct: 10 });
    const high = examplePriceLineTr({ ...base, marginPct: 40 });
    const num = (s: string) => parseFloat(s.split("→")[1].trim().split(" ")[0].replace(",", "."));
    expect(num(high)).toBeGreaterThan(num(low));
  });

  it("UK→UK için £ simgesini kullanır", () => {
    const line = examplePriceLineTr({ ...base, ebaySite: "EBAY_GB", sourceMarket: "UK" });
    expect(line).toContain("£");
    expect(line).not.toContain("$");
  });

  it("para birimi farklıysa sayı uydurmaz", () => {
    const line = examplePriceLineTr({ ...base, ebaySite: "EBAY_GB", sourceMarket: "US" });
    expect(line).toContain("kur");
    expect(line).not.toMatch(/\d+,\d{2}/);
  });

  it("imkânsız marjda hata cümlesi döner, fırlatmaz", () => {
    expect(examplePriceLineTr({ ...base, marginPct: 95 })).toContain("hesaplanamıyor");
  });

  it("marj 0 ise worker gibi varsayılan %20 ile hesaplar", () => {
    expect(examplePriceLineTr({ ...base, marginPct: 0 })).toBe(examplePriceLineTr({ ...base, marginPct: 20 }));
  });

  it("kademeyi ve satış başına en az kârı örnek fiyata katar", () => {
    const flat = examplePriceLineTr({ ...base, amazonPrice: 30, marginPct: 20 });
    const tiered = examplePriceLineTr({ ...base, amazonPrice: 30, marginPct: 20, marginTiers: [{ upTo: 50, marginPct: 40 }, { upTo: null, marginPct: 20 }] });
    const minimum = examplePriceLineTr({ ...base, amazonPrice: 30, marginPct: 20, minProfit: 25 });
    expect(tiered).not.toBe(flat);
    expect(minimum).not.toBe(flat);
  });

  it("kapalı yeni ayarlarda mevcut örneği aynen korur", () => {
    expect(examplePriceLineTr({ ...base, amazonPrice: 20, marginTiers: null, minProfit: 0 })).toBe(examplePriceLineTr(base));
  });
});

describe("monthlyLimitUsage", () => {
  it("doluluk yüzdesini hesaplar", () => {
    expect(monthlyLimitUsage(50, 10)).toEqual({ used: 10, limit: 50, pct: 20, nearLimit: false });
  });

  it("limitin %90'ına gelince nearLimit true olur", () => {
    expect(monthlyLimitUsage(100, 90)?.nearLimit).toBe(true);
  });

  it("yüzdeyi 100'de keser", () => {
    expect(monthlyLimitUsage(10, 25)?.pct).toBe(100);
  });

  it("limit okunmadıysa null döner", () => {
    expect(monthlyLimitUsage(null, 5)).toBeNull();
    expect(monthlyLimitUsage(0, 5)).toBeNull();
  });
});

describe("dailyTargetView", () => {
  it("mağaza yoksa sayı göstermez (no-store)", () => {
    expect(dailyTargetView({ hasStore: false, manual: null, recommended: null, userLimit: 20 }))
      .toEqual({ mode: "no-store", value: null, recommended: null });
  });

  it("öneri varsa ve elle değer yoksa öneriyi izler (auto)", () => {
    expect(dailyTargetView({ hasStore: true, manual: null, recommended: 12, userLimit: 20 }))
      .toEqual({ mode: "auto", value: 12, recommended: 12 });
  });

  it("elle değer önerinin önüne geçer (manual) ve öneriyi korur", () => {
    expect(dailyTargetView({ hasStore: true, manual: 30, recommended: 12, userLimit: 20 }))
      .toEqual({ mode: "manual", value: 30, recommended: 12 });
    expect(dailyTargetView({ hasStore: true, manual: 30, recommended: null, userLimit: 20 }))
      .toEqual({ mode: "manual", value: 30, recommended: null });
  });

  it("limit okunmadıysa genel limite düşer (fallback)", () => {
    expect(dailyTargetView({ hasStore: true, manual: null, recommended: null, userLimit: 20 }))
      .toEqual({ mode: "fallback", value: 20, recommended: null });
  });
});
