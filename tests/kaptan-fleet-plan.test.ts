import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { BACKLOG_CLEAR_DAYS, THEORETICAL_DAILY, type AgentCapacity } from "@/lib/kaptan/capacity";
import { buildFleetPlan } from "@/lib/kaptan/fleet-plan-load";
import {
  computeFleetPlan,
  deriveProductsPerKeyword,
  FLEET_PLAN,
  MAX_PRODUCTS_PER_KEYWORD,
  MIN_KEYWORDS_FOR_RATIO,
  PRODUCT_SAFETY_MARGIN,
  PRODUCTS_PER_KEYWORD_FALLBACK,
  type FleetPlanInput,
} from "@/lib/kaptan/fleet-plan";

const zero = { stock: 0, product: 0, asin: 0 };

const base = (over: Partial<FleetPlanInput> = {}): FleetPlanInput => ({
  speed: { stock: 1500, product: 1500, asin: 150 },
  workload: { ...zero },
  backlog: { ...zero },
  active: { ...zero },
  productsPerKeyword: 10,
  productsPerKeywordMeasured: true,
  ...over,
});

const row = (r: ReturnType<typeof computeFleetPlan>, role: "stock" | "product" | "asin") => r.rows.find((x) => x.role === role)!;

describe("FLEET_PLAN sabitleri", () => {
  it("plan 20 ASIN + 20 stok", () => {
    expect(FLEET_PLAN).toEqual({ asin: 20, stock: 20 });
  });
});

describe("deriveProductsPerKeyword", () => {
  it("yeterli örnek varsa ölçülen oranı verir", () => {
    const r = deriveProductsPerKeyword({ productsCreated: 600, keywordsDone: 100 });
    expect(r).toEqual({ value: 6, measured: true });
  });
  it("örnek azsa (kelime sayısı eşik altı) yedek sabiti kullanır", () => {
    const r = deriveProductsPerKeyword({ productsCreated: 50, keywordsDone: MIN_KEYWORDS_FOR_RATIO - 1 });
    expect(r).toEqual({ value: PRODUCTS_PER_KEYWORD_FALLBACK, measured: false });
  });
  it("hiç ürün isteği yoksa yedek sabiti kullanır", () => {
    const r = deriveProductsPerKeyword({ productsCreated: 0, keywordsDone: 500 });
    expect(r.measured).toBe(false);
    expect(r.value).toBe(PRODUCTS_PER_KEYWORD_FALLBACK);
  });
  it("aşırı büyük oranı kırpar", () => {
    const r = deriveProductsPerKeyword({ productsCreated: 1_000_000, keywordsDone: 100 });
    expect(r).toEqual({ value: MAX_PRODUCTS_PER_KEYWORD, measured: true });
  });
});

describe("computeFleetPlan — ürün verisi ihtiyacı", () => {
  it("20 ASIN toplayıcının üreteceği ürün işinden gereken sayıyı türetir (güvenlik payıyla)", () => {
    // 20 × 150 kelime × 10 ürün = 30.000 ürün/gün ; /1500 = 20 ; ×1.2 = 24
    const r = computeFleetPlan(base());
    expect(row(r, "product").planned).toBe(Math.ceil((20 * 150 * 10 * (1 + PRODUCT_SAFETY_MARGIN)) / 1500));
    expect(r.needProduct).toBe(24);
  });

  it("mevcut ürün iş yükü eklenir; çalışan ASIN toplayıcının işi ikinci kez sayılmaz", () => {
    // 5 ASIN toplayıcı zaten çalışıyor → 15 yeni × 150 × 10 = 22.500 ; + mevcut 3000 = 25.500 ; ×1.2 /1500 = 20.4 → 21
    const r = computeFleetPlan(base({ workload: { ...zero, product: 3000 }, active: { ...zero, asin: 5 } }));
    expect(r.needProduct).toBe(21);
    expect(row(r, "product").dailyDemand).toBe(25_500);
  });

  it("ölçülen hızları kullanır (ürün verisi eklentisi daha hızlıysa daha az gerekir)", () => {
    const slow = computeFleetPlan(base({ speed: { stock: 1500, product: 1000, asin: 150 } }));
    const fast = computeFleetPlan(base({ speed: { stock: 1500, product: 3000, asin: 150 } }));
    expect(slow.needProduct).toBeGreaterThan(fast.needProduct);
    expect(fast.needProduct).toBe(Math.ceil((20 * 150 * 10 * 1.2) / 3000));
  });

  it("ölçüm yoksa (null/eksik) kuramsal hıza düşer", () => {
    const r = computeFleetPlan(base({ speed: { stock: null, product: undefined, asin: null } }));
    const expected = Math.ceil((20 * THEORETICAL_DAILY.asin * 10 * 1.2) / THEORETICAL_DAILY.product);
    expect(r.needProduct).toBe(expected);
    expect(row(r, "asin").dailyCapacity).toBe(20 * THEORETICAL_DAILY.asin);
    expect(row(r, "stock").dailyCapacity).toBe(20 * THEORETICAL_DAILY.stock);
  });

  it("güvenlik payını yukarı yuvarlar", () => {
    // tam 1500 ürün/gün üretilince 1 eklenti yetmeli ama pay yüzünden 2 olmalı
    const r = computeFleetPlan(
      base({ plan: { asin: 10, stock: 0 }, productsPerKeyword: 1, speed: { stock: 1500, product: 1500, asin: 150 } })
    );
    // 10 × 150 × 1 = 1500 → ×1.2 = 1800 → /1500 = 1.2 → 2
    expect(r.needProduct).toBe(2);
  });

  it("iş hiç yoksa bile en az 1 ürün verisi eklentisi önerir", () => {
    const r = computeFleetPlan(base({ plan: { asin: 0, stock: 0 } }));
    expect(r.needProduct).toBe(1);
    expect(row(r, "asin").dailyDemand).toBe(0);
    expect(row(r, "stock").dailyDemand).toBe(0);
  });

  it("negatif / bozuk girdiyi 0 sayar", () => {
    const r = computeFleetPlan(base({ workload: { stock: -5, product: -10, asin: Number.NaN }, backlog: { stock: -1, product: -3, asin: -2 } }));
    expect(row(r, "product").dailyDemand).toBeGreaterThanOrEqual(0);
    expect(row(r, "asin").dailyDemand).toBe(0);
    expect(Number.isFinite(r.needProduct)).toBe(true);
  });
});

describe("computeFleetPlan — durum ve özet", () => {
  it("yeterli ürün verisi eklentisi + yetişen planla 'güvenli' döner", () => {
    const r = computeFleetPlan(base({ active: { stock: 20, asin: 20, product: 30 }, workload: { stock: 12_000, product: 500, asin: 400 }, backlog: { stock: 0, product: 500, asin: 400 } }));
    expect(r.safe).toBe(true);
    expect(r.headline).toBe("Sistem güvenli");
    expect(r.rows.every((x) => x.status === "yeterli")).toBe(true);
    expect(r.summary).toBe(`20 ASIN toplayıcı + 20 stok kontrol için ${r.needProduct} ürün verisi eklentisi yeterli`);
  });

  it("ürün verisi eklentisi gerekenden azsa 'eksik' ve kaç tane daha eklenecek yazar", () => {
    const r = computeFleetPlan(base({ active: { stock: 20, asin: 0, product: 10 } }));
    expect(r.needProduct).toBe(24);
    const p = row(r, "product");
    expect(p.status).toBe("eksik");
    expect(p.missing).toBe(14);
    expect(r.safe).toBe(false);
    expect(r.headline).toBe("Eksik: 14 tane daha ürün verisi eklentisi ekle");
  });

  it("stok iş yükü 20 eklentinin kapasitesini aşarsa stok 'eksik' olur", () => {
    // 20 × 1500 = 30.000 ; 33.000 ürün takipte → 22 gerekir → 2 tane plan dışı eksik
    const r = computeFleetPlan(base({ active: { stock: 20, asin: 20, product: 99 }, workload: { ...zero, stock: 33_000 } }));
    const s = row(r, "stock");
    expect(s.status).toBe("eksik");
    expect(s.missing).toBe(2);
    expect(r.safe).toBe(false);
    expect(r.headline).toContain("stok kontrol");
  });

  it("ASIN kuyruğu planlanan hızla BACKLOG_CLEAR_DAYS'ten uzun sürerse 'eksik' olur", () => {
    // kapasite 3000 kelime/gün ; kuyruk 3000×2 + 1 = 6001 kelime → 2,0003 gün → eksik
    const backlog = 20 * 150 * BACKLOG_CLEAR_DAYS + 1;
    const r = computeFleetPlan(base({ active: { stock: 20, asin: 20, product: 99 }, workload: { ...zero, asin: backlog }, backlog: { ...zero, asin: backlog } }));
    const a = row(r, "asin");
    expect(a.status).toBe("eksik");
    expect(a.backlogClearDays ?? Infinity).toBeGreaterThanOrEqual(BACKLOG_CLEAR_DAYS);
    expect(a.missing).toBeGreaterThanOrEqual(1);
    expect(r.safe).toBe(false);
  });

  it("kuyruk tam sınırdaysa yeterli sayılır ve satırlarda 'şu an / plan' alanları vardır", () => {
    const backlog = 20 * 150 * BACKLOG_CLEAR_DAYS;
    const r = computeFleetPlan(base({ active: { stock: 7, asin: 3, product: 99 }, workload: { ...zero, asin: backlog }, backlog: { ...zero, asin: backlog } }));
    const a = row(r, "asin");
    expect(a.status).toBe("yeterli");
    expect(a.current).toBe(3);
    expect(a.planned).toBe(20);
    expect(row(r, "stock").current).toBe(7);
    expect(row(r, "stock").planned).toBe(20);
  });

  it("ürün verisi kuyruğu 'planda' kaç günde biter hesaplanır", () => {
    const r = computeFleetPlan(base({ plan: { asin: 0, stock: 0 }, workload: { ...zero, product: 3000 }, backlog: { ...zero, product: 3000 } }));
    // gerekli: ceil(3000×1.2/1500)=3 → kapasite 4500 → 3000/4500 = 0.7 gün
    expect(row(r, "product").planned).toBe(3);
    expect(row(r, "product").dailyCapacity).toBe(4500);
    expect(row(r, "product").backlogClearDays).toBe(0.7);
  });

  it("ürün/kelime oranını ve kaynağını (ölçülen mi) sonuçta taşır", () => {
    const r = computeFleetPlan(base({ productsPerKeyword: 8, productsPerKeywordMeasured: false }));
    expect(r.productsPerKeyword).toBe(8);
    expect(r.productsPerKeywordMeasured).toBe(false);
  });
});

describe("buildFleetPlan (kapasite satırlarından)", () => {
  const now = new Date("2026-12-14T12:00:00.000Z");
  const cap = (role: "stock" | "product" | "asin", market: "US" | "UK", over: Partial<AgentCapacity> = {}): AgentCapacity => ({
    role, market, active: 0, total: 0, target: 0, perAgentDaily: 0, workload: 0, doneLast24h: 0, enough: true,
    measuredPerAgentDaily: null, backlog: 0, backlogDays: 0, measured: false, slow: false, throttled: 0, ...over,
  });

  it("US + UK iş yükü, kuyruk ve açık eklentileri toplar; ölçüm yoksa kuramsal hız + yedek oran", () => {
    const caps = [
      cap("stock", "US", { workload: 1000, active: 2 }),
      cap("stock", "UK", { workload: 500, active: 1 }),
      cap("product", "US", { workload: 200, backlog: 50, active: 1 }),
      cap("product", "UK", { workload: 100, backlog: 20 }),
      cap("asin", "US", { workload: 30, backlog: 30, active: 4 }),
      cap("asin", "UK"),
    ];
    const r = buildFleetPlan([], caps, { productsCreated: 0, keywordsDone: 0 }, now);
    expect(row(r, "stock").current).toBe(3);
    expect(row(r, "stock").dailyDemand).toBe(1500);
    expect(row(r, "product").backlog).toBe(70);
    expect(row(r, "product").current).toBe(1);
    expect(row(r, "asin").current).toBe(4);
    expect(row(r, "asin").perAgentDaily).toBe(THEORETICAL_DAILY.asin);
    expect(r.productsPerKeyword).toBe(PRODUCTS_PER_KEYWORD_FALLBACK);
    expect(r.productsPerKeywordMeasured).toBe(false);
  });

  it("ölçülen oranı kullanır", () => {
    const r = buildFleetPlan([], [], { productsCreated: 400, keywordsDone: 100 }, now);
    expect(r.productsPerKeyword).toBe(4);
    expect(r.productsPerKeywordMeasured).toBe(true);
  });
});

describe("filo planı metinleri", () => {
  const stockCase = () =>
    computeFleetPlan(base({ speed: { stock: 1480, product: 1840, asin: 233 }, workload: { ...zero, stock: 26_419 }, active: { stock: 24, asin: 1, product: 1 } }));

  it("kart sırası: Stok kontrol, Ürün verisi, ASIN toplayıcı", () => {
    expect(stockCase().rows.map((r) => r.role)).toEqual(["stock", "product", "asin"]);
  });

  it("üstteki kutu gerçek aritmetiği düz Türkçe yazar (tr-TR binlik ayraç, kalın gereken)", () => {
    const r = stockCase();
    expect(r.intro).toBe(
      "Bir stok kontrol eklentisi günde ~1.480 ürüne bakıyor. 26.419 ürünün her birine her gün bakmak için 26.419 ÷ 1.480 ≈ **18 eklenti** gerekiyor; şu an 24 çalışıyor — yeterli."
    );
  });

  it("stok yetmiyorsa kutu kaç eklenti eksik olduğunu söyler", () => {
    const r = computeFleetPlan(base({ speed: { stock: 1480, product: 1500, asin: 150 }, workload: { ...zero, stock: 26_419 }, active: { ...zero, stock: 10 } }));
    expect(r.intro).toContain("şu an 10 çalışıyor — 8 eklenti eksik.");
  });

  it("takipte ürün yoksa gereksiz hesap yazmaz", () => {
    const r = computeFleetPlan(base({ active: { ...zero, stock: 3 } }));
    expect(r.intro).toContain("takipte yayında ürün yok");
  });

  it("stok kartı: rozet yeşil, çubuk dolu, açıklamada gerçek sayılar", () => {
    const s = row(stockCase(), "stock");
    expect(s.pill).toBe("24 / 18 açık ✓");
    expect(s.pillOk).toBe(true);
    expect(s.progress).toBe(1);
    expect(s.target).toBe(18);
    expect(s.description).toBe("Yayındaki 26.419 ilanın Amazon stok/fiyatına bakar. Her ilana günde bir bakış için 18 eklenti gerekir. Bir eklenti günde ~1.480 ürün.");
  });

  it("ürün verisi kartı: eksik rozet, orantılı çubuk, depo girişi ve kuyruk açıklamada", () => {
    // 20 ASIN × 233 × 10 = 46.600 → ×1.2 / 1840 = 30,39 → 31 ; çalışan 10
    const r = computeFleetPlan(
      base({
        speed: { stock: 1480, product: 1840, asin: 233 },
        active: { ...zero, product: 10 },
        backlog: { ...zero, product: 3392 },
        workload: { ...zero, product: 0 },
        depotIntakePerDay: 921.4,
      })
    );
    const p = row(r, "product");
    expect(p.target).toBe(31);
    expect(p.pill).toBe("10 / 31 açık · 21 eksik");
    expect(p.pillOk).toBe(false);
    expect(p.progress).toBeCloseTo(10 / 31, 5);
    expect(p.description).toContain("Son 7 günde depoya günde ~921 ürün girdi.");
    expect(p.description).toContain("Kuyrukta 3.392 aday bekliyor.");
    expect(p.description).toContain("Bir eklenti günde ~1.840 ürün.");
    expect(p.description).toContain("20 ASIN toplayıcının açacağı iş dahil");
  });

  it("depo girişi bilinmiyorsa o cümle yazılmaz", () => {
    const p = row(computeFleetPlan(base()), "product");
    expect(p.description).not.toContain("depoya günde");
  });

  it("ASIN kartı: 'çalışan / plan', kuyruk planla kaç günde biter", () => {
    const r = computeFleetPlan(base({ speed: { stock: 1500, product: 1500, asin: 233 }, active: { ...zero, asin: 1 }, backlog: { ...zero, asin: 4660 }, workload: { ...zero, asin: 4660 } }));
    const a = row(r, "asin");
    expect(a.pill).toBe("1 / 20 plan · 19 eksik");
    expect(a.progress).toBeCloseTo(1 / 20, 5);
    expect(a.description).toContain("Plandaki 20 eklenti günde ~4.660 kelime arar.");
    expect(a.description).toContain("Kuyrukta 4.660 kelime var; bu planla ~1 günde biter.");
    expect(a.description).toContain("Bir eklenti günde ~233 kelime.");
  });

  it("ASIN kuyruğu yetmiyorsa kaç tane daha gerektiğini yazar", () => {
    const backlog = 20 * 150 * 2 + 300; // 6300 → 3150/gün gerekir ... 21 eklenti
    const a = row(computeFleetPlan(base({ active: { ...zero, asin: 20 }, backlog: { ...zero, asin: backlog }, workload: { ...zero, asin: backlog } })), "asin");
    expect(a.pill).toBe("20 / 20 plan ✓");
    expect(a.description).toContain("1 tane daha gerekir.");
  });
});
