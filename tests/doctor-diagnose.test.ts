import { describe, expect, it } from "vitest";
import {
  diagnose,
  effectiveCtrPct,
  globalAiCapFromEnv,
  planPriceNudge,
  remainingQuota,
  sanitizeTitle,
  type DiagnoseInput,
} from "@/lib/listing-health/doctor";

const NOW = new Date("2026-12-12T05:00:00Z");

function base(over: Partial<DiagnoseInput> = {}): DiagnoseInput {
  return {
    ageDays: 20,
    impressions30d: 10,
    views30d: 0,
    sales30d: 0,
    ctrPct: null,
    watchCount: null,
    doctorRound: 0,
    lastDoctorAt: null,
    now: NOW,
    rotationMinAgeDays: 15,
    ...over,
  };
}

describe("diagnose", () => {
  it("trafik verisi yoksa bekler", () => {
    expect(diagnose(base({ impressions30d: null }))).toBe("wait");
    expect(diagnose(base({ sales30d: null }))).toBe("wait");
  });

  it("7 günden genç ilana dokunmaz", () => {
    expect(diagnose(base({ ageDays: 6.9 }))).toBe("wait");
  });

  it("son tedaviden 7 gün geçmediyse bekler", () => {
    const lastDoctorAt = new Date(NOW.getTime() - 3 * 24 * 3600 * 1000);
    expect(diagnose(base({ lastDoctorAt }))).toBe("wait");
  });

  it("tedaviden 7+ gün sonra tekrar değerlendirir", () => {
    const lastDoctorAt = new Date(NOW.getTime() - 8 * 24 * 3600 * 1000);
    expect(diagnose(base({ lastDoctorAt, doctorRound: 1 }))).toBe("price_nudge");
  });

  it("satışı olan ilan sağlıklı", () => {
    expect(diagnose(base({ sales30d: 2 }))).toBe("healthy");
  });

  it("30 günde 50'den az gösterim ve ilk tur → seo_title", () => {
    expect(diagnose(base({ impressions30d: 49 }))).toBe("seo_title");
  });

  it("gösterim eşiği tam 50 ise düşük sayılmaz", () => {
    expect(diagnose(base({ impressions30d: 50, views30d: 0, ctrPct: 3 }))).toBe("healthy");
  });

  it("gösterim var ama CTR %0,5 altı → price_nudge", () => {
    expect(diagnose(base({ impressions30d: 400, views30d: 1, ctrPct: 0.25 }))).toBe("price_nudge");
  });

  it("CTR verilmezse görüntülenme/gösterimden türetir", () => {
    expect(diagnose(base({ impressions30d: 1000, views30d: 2, ctrPct: null }))).toBe("price_nudge");
  });

  it("görüntülenme var ama satış yok (CTR yeterli) → price_nudge", () => {
    expect(diagnose(base({ impressions30d: 300, views30d: 30, ctrPct: 10 }))).toBe("price_nudge");
  });

  it("SEO yapılmış ve hâlâ düşük gösterim → price_nudge (ikinci tedavi)", () => {
    expect(diagnose(base({ impressions30d: 5, doctorRound: 1 }))).toBe("price_nudge");
  });

  it("2 tedavi sonrası, yeterince yaşlı, izleyici yok → rotate_candidate", () => {
    expect(diagnose(base({ doctorRound: 2, ageDays: 30 }))).toBe("rotate_candidate");
  });

  it("izleyicisi olan ilan rotasyona girmez", () => {
    expect(diagnose(base({ doctorRound: 2, ageDays: 30, watchCount: 3 }))).toBe("wait");
  });

  it("rotasyon yaşına ulaşmamış ilan beklemede", () => {
    expect(diagnose(base({ doctorRound: 2, ageDays: 12, rotationMinAgeDays: 30 }))).toBe("wait");
  });

  it("tedavi mümkün değilse (taban) rotasyon yoluna geçer", () => {
    expect(diagnose(base({ impressions30d: 400, views30d: 1, ctrPct: 0.2, noTreatmentPossible: true }))).toBe(
      "rotate_candidate"
    );
  });

  it("watchCount 0 rotasyona engel değil", () => {
    expect(diagnose(base({ doctorRound: 2, watchCount: 0 }))).toBe("rotate_candidate");
  });
});

describe("effectiveCtrPct", () => {
  it("API değerini tercih eder, yoksa türetir, veri yoksa null", () => {
    expect(effectiveCtrPct(1.5, 100, 9)).toBe(1.5);
    expect(effectiveCtrPct(null, 200, 2)).toBe(1);
    expect(effectiveCtrPct(null, 0, 0)).toBeNull();
    expect(effectiveCtrPct(null, null, null)).toBeNull();
  });
});

describe("planPriceNudge", () => {
  const common = { costInEbayCurrency: 20, commission: 0.136, ebaySite: "EBAY_US", extraRate: 0 };

  it("%3 indirir ve yeni marjı döner", () => {
    const plan = planPriceNudge({ ...common, currentPrice: 40, floorPrice: null });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.newPrice).toBe(38.8);
      expect(plan.newMarginPct).toBeGreaterThan(5);
      expect(plan.newMarginPct).toBeLessThan(50);
    }
  });

  it("taban fiyatın altına inmez", () => {
    const plan = planPriceNudge({ ...common, currentPrice: 40, floorPrice: 39.5 });
    expect(plan).toEqual({ ok: false, reason: "floor" });
  });

  it("asgari net marj çiğneniyorsa reddeder", () => {
    // maliyet 33, fiyat 40 → komisyon sonrası marj ~%5'in altında
    const plan = planPriceNudge({ ...common, costInEbayCurrency: 33, currentPrice: 40, floorPrice: null });
    expect(plan).toEqual({ ok: false, reason: "margin" });
  });

  it("asgari kâr tutarı çiğneniyorsa reddeder", () => {
    const plan = planPriceNudge({ ...common, currentPrice: 40, floorPrice: null, minProfit: 15 });
    expect(plan).toEqual({ ok: false, reason: "margin" });
  });

  it("asgari kâr ayarı yoksa eski sonucu korur", () => {
    expect(planPriceNudge({ ...common, currentPrice: 40, floorPrice: null })).toMatchObject({ ok: true, newPrice: 38.8 });
  });

  it("geçersiz girdide güvenli reddeder", () => {
    expect(planPriceNudge({ ...common, currentPrice: 0, floorPrice: null })).toEqual({ ok: false, reason: "invalid" });
    expect(planPriceNudge({ ...common, costInEbayCurrency: 0, currentPrice: 10, floorPrice: null })).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});

describe("kotalar", () => {
  it("mağaza ve global SEO kotasının küçüğünü verir", () => {
    expect(remainingQuota({ storeSeoToday: 0, storePriceToday: 0, globalSeoToday: 0, globalCap: 200 })).toEqual({
      seo: 20,
      price: 100,
    });
    expect(remainingQuota({ storeSeoToday: 5, storePriceToday: 90, globalSeoToday: 195, globalCap: 200 })).toEqual({
      seo: 5,
      price: 10,
    });
    expect(remainingQuota({ storeSeoToday: 25, storePriceToday: 120, globalSeoToday: 300, globalCap: 200 })).toEqual({
      seo: 0,
      price: 0,
    });
  });

  it("DOCTOR_DAILY_AI_CAP env ayrıştırması", () => {
    expect(globalAiCapFromEnv(undefined)).toBe(200);
    expect(globalAiCapFromEnv("")).toBe(200);
    expect(globalAiCapFromEnv("50")).toBe(50);
    expect(globalAiCapFromEnv("0")).toBe(0);
    expect(globalAiCapFromEnv("abc")).toBe(200);
    expect(globalAiCapFromEnv("-5")).toBe(200);
  });
});

describe("sanitizeTitle", () => {
  it("80 karakteri aşmaz ve kelime ortasından kesmez", () => {
    const long = "Wireless Bluetooth Headphones Over Ear Noise Cancelling Foldable Lightweight Headset With Mic Black";
    const out = sanitizeTitle(long)!;
    expect(out.length).toBeLessThanOrEqual(80);
    expect(long.startsWith(out)).toBe(true);
    expect(long[out.length]).toBe(" ");
  });
  it("çok kısa başlığı reddeder", () => {
    expect(sanitizeTitle("  short ")).toBeNull();
  });
});
