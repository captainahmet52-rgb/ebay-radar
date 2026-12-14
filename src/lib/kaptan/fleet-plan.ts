// Kaptan "Filo planı": 20 ASIN toplayıcı + 20 stok kontrol için kaç ürün verisi eklentisi gerekir?
// Saf matematik (DB yok — test edilir). Girdileri fleet-plan-load.ts toplar.
//
// Mantık:
//   - ASIN toplayıcı: kuyruktaki kelimeler planlanan hızla BACKLOG_CLEAR_DAYS günde bitmeli.
//   - Stok kontrol: takipteki her ürüne günde 1 kez bakılabilmeli (kapasite >= takipteki ürün).
//   - Ürün verisi: gereken sayı hesaplanır =
//       ceil( (mevcut ürün işi + henüz çalışmayan planlı ASIN toplayıcıların üreteceği ürün işi) × (1 + pay) / eklenti hızı ), en az 1.
//     Çalışan ASIN toplayıcıların ürettiği iş zaten "mevcut ürün işi"nde (bekleyen + son 24 sa biten) olduğundan ikinci kez sayılmaz.

import { BACKLOG_CLEAR_DAYS, THEORETICAL_DAILY, type CapacityRole } from "@/lib/kaptan/capacity";
import { asinDescription, pillText, productDescription, progressOf, stockDescription, stockIntro } from "@/lib/kaptan/fleet-plan-text";

/** Plan: kaç ASIN toplayıcı ve stok kontrol eklentisi kurulacak (kolayca değiştirilebilir). */
export const FLEET_PLAN = { asin: 20, stock: 20 } as const;

/** Ürün verisi ihtiyacına eklenen güvenlik payı (eklentiler kapanır, yavaşlar, sayfa hata verir). */
export const PRODUCT_SAFETY_MARGIN = 0.2;

/**
 * Stok kontrol işinin ürün verisi kuyruğuna eklediği pay. Stok kontrol eklentileri kendi kuyruğundan
 * (/api/scanner/stock) okur, ürün verisi kuyruğuna iş yazmaz → 0. İleride değişirse buradan ayarlanır.
 */
export const STOCK_TO_PRODUCT_SHARE = 0;

/** Ölçüm yokken: bitmiş her anahtar kelimenin ürettiği tahmini ürün-sayfası işi. */
export const PRODUCTS_PER_KEYWORD_FALLBACK = 8;
/** Oranın ölçülebilmesi için son günlerde en az bu kadar kelime bitmiş olmalı. */
export const MIN_KEYWORDS_FOR_RATIO = 20;
/** Tek kelimenin ürettiği ürün işi bu değerle kırpılır (garip veri hesabı bozmasın). */
export const MAX_PRODUCTS_PER_KEYWORD = 60;

export const ROLE_LABEL: Record<CapacityRole, string> = { asin: "ASIN toplayıcı", stock: "Stok kontrol", product: "Ürün verisi" };
const ROLE_NOUN: Record<CapacityRole, string> = { asin: "ASIN toplayıcı", stock: "stok kontrol", product: "ürün verisi" };
/** Kart sırası: Stok kontrol, Ürün verisi, ASIN toplayıcı. */
const ROW_ORDER: CapacityRole[] = ["stock", "product", "asin"];

export interface FleetPlanCounts {
  asin: number;
  stock: number;
}

export type RoleNumbers = Record<CapacityRole, number>;

export interface FleetPlanInput {
  /** Rol başına ölçülen günlük hız (estimateSpeed.perAgentDaily); yoksa kuramsal hıza düşer. */
  speed: Partial<Record<CapacityRole, number | null | undefined>>;
  /** Günlük iş yükü (US + UK toplamı): stok = takipteki ürün, ürün = bekleyen + son 24 sa biten, asin = bekleyen kelime. */
  workload: RoleNumbers;
  /** Kuyrukta bekleyen + kiradaki iş (US + UK toplamı). */
  backlog: RoleNumbers;
  /** Şu an açık (çalışan) eklenti sayısı (US + UK toplamı). */
  active: RoleNumbers;
  /** Bitmiş her ASIN kelimesinin ürettiği ürün-sayfası işi. */
  productsPerKeyword: number;
  /** Oran DB'den ölçüldü mü (true) yoksa yedek sabit mi (false). */
  productsPerKeywordMeasured: boolean;
  /** Son 7 günde depoya günde ortalama giren ürün (yoksa null). */
  depotIntakePerDay?: number | null;
  plan?: FleetPlanCounts;
}

/** Sayısal alanlar (metin alanları computeFleetPlan sonunda eklenir). */
export interface FleetRowCore {
  role: CapacityRole;
  label: string;
  /** Planlanan eklenti sayısı (ürün verisi için: hesaplanan "gereken"). */
  planned: number;
  current: number;
  /** Planlanan sayıyla günlük kapasite. */
  dailyCapacity: number;
  /** Günlük iş (ASIN: kuyruktaki kelime; stok: takipteki ürün; ürün: beklenen günlük ürün işi). */
  dailyDemand: number;
  backlog: number;
  /** Kuyruk planlanan kapasiteyle kaç günde biter. */
  backlogClearDays: number | null;
  status: "yeterli" | "eksik";
  /** Ürün verisi: gereken - şu an. ASIN/stok: plan yetmiyorsa plana EK gereken sayı. */
  missing: number;
  perAgentDaily: number;
}

export interface FleetRow extends FleetRowCore {
  /** Karttaki hedef: stok/ürün için "gereken", ASIN için plan sayısı. */
  target: number;
  /** min(çalışan / hedef, 1) — doluluk çubuğu. */
  progress: number;
  /** Rozet: "24 / 18 açık ✓" ya da "1 / 3 açık · 2 eksik". */
  pill: string;
  pillOk: boolean;
  /** Düz Türkçe açıklama (gerçek rakamlarla). */
  description: string;
}

export interface FleetPlanResult {
  rows: FleetRow[];
  needProduct: number;
  safe: boolean;
  /** "Sistem güvenli" ya da "Eksik: N tane daha … eklentisi ekle". */
  headline: string;
  summary: string;
  /** Üstteki açıklama kutusu ("**kalın**" işaretli). */
  intro: string;
  productsPerKeyword: number;
  productsPerKeywordMeasured: boolean;
  /** Ürün verisi hesabındaki güvenlik payı, yüzde olarak (ekranda göstermek için). */
  safetyMarginPct: number;
  plan: FleetPlanCounts;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const clean = (n: number | null | undefined): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
const speedOf = (input: FleetPlanInput, role: CapacityRole): number => {
  const s = clean(input.speed[role]);
  return s > 0 ? s : THEORETICAL_DAILY[role];
};

/** Son günlerde yaratılan ürün istekleri / bitmiş kelimeler → ürün işi oranı; örnek azsa yedek sabit. */
export function deriveProductsPerKeyword(sample: { productsCreated: number; keywordsDone: number }): { value: number; measured: boolean } {
  const { productsCreated, keywordsDone } = sample;
  if (keywordsDone < MIN_KEYWORDS_FOR_RATIO || productsCreated <= 0) return { value: PRODUCTS_PER_KEYWORD_FALLBACK, measured: false };
  const ratio = Math.min(MAX_PRODUCTS_PER_KEYWORD, productsCreated / keywordsDone);
  return { value: round1(ratio), measured: true };
}

/** Kayan nokta artığı yüzünden "24.000000000000004 → 25" olmasın. */
const ceilSafe = (n: number): number => Math.ceil(Math.round(n * 1e6) / 1e6);
/** Kuyruk kaç günde biter; kapasite yoksa (hiç eklenti planlanmamış) null. */
const clearDays = (backlog: number, capacity: number): number | null => (backlog <= 0 ? 0 : capacity <= 0 ? null : round1(backlog / capacity));

export function computeFleetPlan(input: FleetPlanInput): FleetPlanResult {
  const plan = input.plan ?? FLEET_PLAN;
  const speed = { asin: speedOf(input, "asin"), stock: speedOf(input, "stock"), product: speedOf(input, "product") };
  const load = (role: CapacityRole) => Math.floor(clean(input.workload[role]));
  const queue = (role: CapacityRole) => Math.floor(clean(input.backlog[role]));
  const current = (role: CapacityRole) => Math.floor(clean(input.active[role]));
  const ppk = clean(input.productsPerKeyword);

  // ASIN toplayıcı: kuyruk planlanan hızla BACKLOG_CLEAR_DAYS günde bitmeli
  const asinCap = plan.asin * speed.asin;
  const asinBacklog = queue("asin");
  const asinDays = clearDays(asinBacklog, asinCap);
  const asinNeeded = ceilSafe(asinBacklog / (speed.asin * BACKLOG_CLEAR_DAYS));
  // Yuvarlanmamış kıyas: 2,0003 gün "2" görünse de yetmez
  const asinOk = asinBacklog <= asinCap * BACKLOG_CLEAR_DAYS;

  // Stok kontrol: her ürüne günde 1 bakış
  const stockLoad = load("stock");
  const stockCap = plan.stock * speed.stock;
  const stockNeeded = ceilSafe(stockLoad / speed.stock);
  const stockOk = stockCap >= stockLoad;

  // Ürün verisi: mevcut iş + henüz çalışmayan planlı ASIN toplayıcıların üreteceği iş
  const notRunningAsin = Math.max(0, plan.asin - current("asin"));
  const newFromAsin = notRunningAsin * speed.asin * ppk;
  const productDemand = load("product") + newFromAsin + stockLoad * STOCK_TO_PRODUCT_SHARE;
  const needProduct = Math.max(1, ceilSafe((productDemand * (1 + PRODUCT_SAFETY_MARGIN)) / speed.product));
  const productCap = needProduct * speed.product;
  const productBacklog = queue("product");
  const productMissing = Math.max(0, needProduct - current("product"));

  const rows: Record<CapacityRole, FleetRowCore> = {
    asin: {
      role: "asin",
      label: ROLE_LABEL.asin,
      planned: plan.asin,
      current: current("asin"),
      dailyCapacity: asinCap,
      dailyDemand: load("asin"),
      backlog: asinBacklog,
      backlogClearDays: asinDays,
      status: asinOk ? "yeterli" : "eksik",
      missing: asinOk ? 0 : Math.max(0, asinNeeded - plan.asin),
      perAgentDaily: speed.asin,
    },
    stock: {
      role: "stock",
      label: ROLE_LABEL.stock,
      planned: plan.stock,
      current: current("stock"),
      dailyCapacity: stockCap,
      dailyDemand: stockLoad,
      backlog: 0,
      backlogClearDays: 0,
      status: stockOk ? "yeterli" : "eksik",
      missing: stockOk ? 0 : Math.max(0, stockNeeded - plan.stock),
      perAgentDaily: speed.stock,
    },
    product: {
      role: "product",
      label: ROLE_LABEL.product,
      planned: needProduct,
      current: current("product"),
      dailyCapacity: productCap,
      dailyDemand: Math.round(productDemand),
      backlog: productBacklog,
      backlogClearDays: clearDays(productBacklog, productCap),
      status: productMissing === 0 ? "yeterli" : "eksik",
      missing: productMissing,
      perAgentDaily: speed.product,
    },
  };

  const intakePerDay = typeof input.depotIntakePerDay === "number" && input.depotIntakePerDay > 0 ? input.depotIntakePerDay : null;
  const decorate = (r: FleetRowCore, target: number, description: string): FleetRow => {
    const pill = pillText(r.role, r.current, target);
    return { ...r, target, progress: progressOf(r.current, target), pill: pill.text, pillOk: pill.ok, description };
  };
  const marginPct = Math.round(PRODUCT_SAFETY_MARGIN * 100);
  const decorated: Record<CapacityRole, FleetRow> = {
    stock: decorate(rows.stock, stockNeeded, stockDescription({ current: rows.stock.current, target: stockNeeded, perAgentDaily: speed.stock, listings: stockLoad, plan: plan.stock })),
    product: decorate(
      rows.product,
      needProduct,
      productDescription({
        current: rows.product.current, target: needProduct, perAgentDaily: speed.product, demand: productDemand, backlog: productBacklog,
        intakePerDay, plannedAsin: plan.asin, marginPct,
      })
    ),
    asin: decorate(
      rows.asin,
      plan.asin,
      asinDescription({
        current: rows.asin.current, target: plan.asin, perAgentDaily: speed.asin, backlog: asinBacklog, clearDays: asinDays,
        queueOk: asinOk, extraNeeded: rows.asin.missing,
      })
    ),
  };
  const ordered = ROW_ORDER.map((r) => decorated[r]);
  const lacking = ordered.filter((r) => r.missing > 0);
  const safe = lacking.length === 0;
  const headline = safe
    ? "Sistem güvenli"
    : `Eksik: ${lacking.map((r) => `${r.missing} tane daha ${ROLE_NOUN[r.role]}`).join(", ")} eklentisi ekle`;

  return {
    rows: ordered,
    needProduct,
    safe,
    headline,
    intro: stockIntro({ current: rows.stock.current, target: stockNeeded, perAgentDaily: speed.stock, listings: stockLoad }),
    summary: `${plan.asin} ASIN toplayıcı + ${plan.stock} stok kontrol için ${needProduct} ürün verisi eklentisi yeterli`,
    productsPerKeyword: ppk,
    productsPerKeywordMeasured: input.productsPerKeywordMeasured,
    safetyMarginPct: marginPct,
    plan: { asin: plan.asin, stock: plan.stock },
  };
}
