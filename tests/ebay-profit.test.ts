import { describe, test, expect } from "vitest";
import { DEFAULT_EBAY_FEE_RATE } from "@/lib/ebay-markets";
import {
  calculateEbayProfit,
  computeProfit,
  DEFAULT_FEE_PERCENT,
  parseDecimal,
  type ProfitFormValues,
  type ProfitResult,
} from "@/lib/tools/ebay-profit";

const form = (over: Partial<ProfitFormValues> = {}): ProfitFormValues => ({
  cost: "20",
  salePrice: "40",
  feePercent: "10",
  fixedFee: "",
  shipping: "",
  ...over,
});

function okResult(values: ProfitFormValues): ProfitResult {
  const out = calculateEbayProfit(values);
  if (!out.ok) throw new Error(`beklenmeyen hata: ${out.error}`);
  return out.result;
}

function expectNoNaN(result: ProfitResult) {
  for (const v of [result.feeAmount, result.netProfit, result.marginPercent]) expect(Number.isFinite(v)).toBe(true);
  if (result.breakEvenPrice !== null) expect(Number.isFinite(result.breakEvenPrice)).toBe(true);
}

describe("DEFAULT_FEE_PERCENT", () => {
  test("platformun varsayılan oranından türetilir (tek kaynak)", () => {
    expect(DEFAULT_FEE_PERCENT).toBeCloseTo(DEFAULT_EBAY_FEE_RATE * 100, 10);
    expect(DEFAULT_FEE_PERCENT).toBe(13.6);
  });
});

describe("parseDecimal", () => {
  test("nokta ve virgül ondalığını okur", () => {
    expect(parseDecimal("12.5")).toBe(12.5);
    expect(parseDecimal("12,5")).toBe(12.5);
    expect(parseDecimal("  7 ")).toBe(7);
    expect(parseDecimal(".5")).toBe(0.5);
  });

  test("binlik nokta + ondalık virgül", () => {
    expect(parseDecimal("1.234,56")).toBe(1234.56);
  });

  test("boş ve geçersiz metin null döner", () => {
    for (const bad of ["", "   ", "abc", "1.2.3", "12abc", "--5", "1e5", "Infinity", "NaN"]) {
      expect(parseDecimal(bad), bad).toBeNull();
    }
  });
});

describe("computeProfit / calculateEbayProfit — normal durum", () => {
  test("ücret, net kâr, marj ve başabaş fiyat", () => {
    const r = okResult(form({ cost: "20", salePrice: "40", feePercent: "10", fixedFee: "0,30", shipping: "2" }));
    expect(r.feeAmount).toBe(4.3); // 40×0,10 + 0,30
    expect(r.netProfit).toBe(13.7); // 40 − 20 − 2 − 4,30
    expect(r.marginPercent).toBe(34.25);
    expect(r.isLoss).toBe(false);
    // (20 + 2 + 0,30) / 0,90 = 24,777… → yukarı yuvarlanır
    expect(r.breakEvenPrice).toBe(24.78);
  });

  test("boş sabit ücret ve kargo sıfır sayılır", () => {
    const r = okResult(form());
    expect(r.feeAmount).toBe(4);
    expect(r.netProfit).toBe(16);
    expect(r.marginPercent).toBe(40);
  });

  test("boş komisyon alanı varsayılan oranı kullanır", () => {
    const r = okResult(form({ feePercent: "" }));
    expect(r.feeAmount).toBe(5.44); // 40 × 0,136
  });

  test("virgüllü girişler çalışır", () => {
    const r = okResult(form({ cost: "12,50", salePrice: "25,00", feePercent: "13,6" }));
    expect(r.feeAmount).toBe(3.4);
    expect(r.netProfit).toBe(9.1);
  });
});

describe("zarar ve sıfır durumları", () => {
  test("maliyet satıştan yüksekse zarar işaretlenir", () => {
    const r = okResult(form({ cost: "50", salePrice: "40" }));
    expect(r.isLoss).toBe(true);
    expect(r.netProfit).toBeLessThan(0);
    expect(r.marginPercent).toBeLessThan(0);
    expectNoNaN(r);
  });

  test("maliyet sıfır olabilir", () => {
    const r = okResult(form({ cost: "0", salePrice: "10", feePercent: "10" }));
    expect(r.netProfit).toBe(9);
    expect(r.breakEvenPrice).toBe(0);
  });

  test("komisyon sıfır → ücret yalnız sabit ücrettir", () => {
    const r = okResult(form({ feePercent: "0", fixedFee: "0,50" }));
    expect(r.feeAmount).toBe(0.5);
    expect(r.netProfit).toBe(19.5);
    expect(r.breakEvenPrice).toBe(20.5);
  });

  test("tam başabaş noktasında kâr sıfırdır", () => {
    const r = okResult(form({ cost: "18", salePrice: "20", feePercent: "10" }));
    expect(r.netProfit).toBe(0);
    expect(r.isLoss).toBe(false);
    expect(Object.is(r.netProfit, -0)).toBe(false);
  });
});

describe("başabaş fiyatın doğruluğu", () => {
  const cases: Array<Partial<ProfitFormValues>> = [
    { cost: "20", feePercent: "13,6", fixedFee: "0,3", shipping: "4" },
    { cost: "7,77", feePercent: "9,99", fixedFee: "0,45", shipping: "1,23" },
    { cost: "100", feePercent: "0", fixedFee: "0", shipping: "0" },
    { cost: "0,01", feePercent: "50", fixedFee: "0", shipping: "0" },
    { cost: "333,33", feePercent: "99", fixedFee: "1", shipping: "10" },
  ];

  for (const c of cases) {
    test(`maliyet ${c.cost}, oran ${c.feePercent}: başabaş fiyatta kâr eksiye düşmez, 1 sent altında zarar eder`, () => {
      const base = okResult(form({ ...c, salePrice: "100" }));
      expect(base.breakEvenPrice).not.toBeNull();
      const be = base.breakEvenPrice as number;
      const atBe = okResult(form({ ...c, salePrice: String(be) }));
      expect(atBe.netProfit).toBeGreaterThanOrEqual(0);
      if (be >= 0.02) {
        const below = okResult(form({ ...c, salePrice: String(Math.round((be - 0.01) * 100) / 100) }));
        expect(below.netProfit).toBeLessThanOrEqual(0);
      }
    });
  }

  test("başabaş fiyat satış fiyatından bağımsızdır", () => {
    const a = okResult(form({ salePrice: "30" })).breakEvenPrice;
    const b = okResult(form({ salePrice: "300" })).breakEvenPrice;
    expect(a).toBe(b);
  });

  test("komisyon %100 ve üzeri hesaba girmez; computeProfit'te başabaş null", () => {
    const r = computeProfit({ cost: 10, salePrice: 20, feePercent: 100, fixedFee: 0, shipping: 0 });
    expect(r.breakEvenPrice).toBeNull();
    expectNoNaN(r);
  });
});

describe("geçersiz, negatif ve boş girdiler", () => {
  const errorOf = (values: ProfitFormValues): string => {
    const out = calculateEbayProfit(values);
    expect(out.ok).toBe(false);
    return out.ok ? "" : out.error;
  };

  test("zorunlu alanlar boşsa Türkçe hata", () => {
    expect(errorOf(form({ cost: "" }))).toContain("Ürün maliyeti");
    expect(errorOf(form({ salePrice: "  " }))).toContain("satış fiyatı");
  });

  test("sayı olmayan metin hata verir", () => {
    expect(errorOf(form({ cost: "abc" }))).toContain("geçerli bir sayı");
    expect(errorOf(form({ shipping: "5x" }))).toContain("Kargo");
    expect(errorOf(form({ feePercent: "yüz" }))).toContain("komisyon");
  });

  test("negatif değerler hata verir", () => {
    expect(errorOf(form({ cost: "-1" }))).toContain("negatif");
    expect(errorOf(form({ salePrice: "-40" }))).toContain("negatif");
    expect(errorOf(form({ fixedFee: "-0,3" }))).toContain("negatif");
    expect(errorOf(form({ shipping: "-2" }))).toContain("negatif");
    expect(errorOf(form({ feePercent: "-5" }))).toContain("negatif");
  });

  test("satış fiyatı sıfır olamaz", () => {
    expect(errorOf(form({ salePrice: "0" }))).toContain("sıfırdan büyük");
  });

  test("komisyon %100 veya üzeri hata verir", () => {
    expect(errorOf(form({ feePercent: "100" }))).toContain("%100");
    expect(errorOf(form({ feePercent: "150" }))).toContain("%100");
  });

  test("aşırı büyük değer yazım hatası sayılır", () => {
    expect(errorOf(form({ cost: "99999999999" }))).toContain("çok büyük");
  });

  test("hiçbir geçersiz girdide NaN ya da Infinity üretilmez", () => {
    const junk = ["", " ", "NaN", "Infinity", "-Infinity", "1e999", "--", ".", ",", "0x10", "1,2,3"];
    for (const cost of junk) {
      for (const salePrice of junk.concat(["10"])) {
        const out = calculateEbayProfit(form({ cost, salePrice }));
        if (out.ok) expectNoNaN(out.result);
        else expect(out.error).not.toMatch(/NaN|Infinity|undefined/);
      }
    }
  });
});
