/**
 * eBay kâr hesaplama aracının saf matematiği (herkese açık /ebay-kar-hesaplama sayfası).
 * Yan etkisiz, istemci ve sunucuda çalışır. Girdi metin olarak gelir (form alanları); geçersiz,
 * negatif veya boş değerlerde sonuç yerine anlaşılır Türkçe hata mesajı döner — hiçbir yerde NaN çıkmaz.
 *
 * Vergi, iade, kur farkı ve reklam gibi kalemler BU hesaba dahil değildir.
 */
import { DEFAULT_EBAY_FEE_RATE } from "@/lib/ebay-markets";

/** Varsayılan komisyon yüzdesi (platformun 0–1 oranından türetilir; ör. 0.136 → 13.6). */
export const DEFAULT_FEE_PERCENT = Math.round(DEFAULT_EBAY_FEE_RATE * 1000) / 10;

/** Makul üst sınır: bundan büyük girdiler yazım hatası sayılır. */
export const MAX_AMOUNT = 1_000_000;

/** Form alanlarının ham (metin) değerleri. */
export interface ProfitFormValues {
  cost: string;
  salePrice: string;
  feePercent: string;
  fixedFee: string;
  shipping: string;
}

/** Doğrulanmış sayısal girdiler (USD ve yüzde). */
export interface ProfitInputs {
  cost: number;
  salePrice: number;
  feePercent: number;
  fixedFee: number;
  shipping: number;
}

export interface ProfitResult {
  /** Satıştan kesilen eBay ücreti = satış × oran + sabit ücret */
  feeAmount: number;
  /** Satış − ürün maliyeti − kargo − eBay ücreti */
  netProfit: number;
  /** Net kâr / satış fiyatı, yüzde */
  marginPercent: number;
  /** Kâr = 0 olan satış fiyatı; ücret oranı %100 ve üzeri ise hesaplanamaz (null) */
  breakEvenPrice: number | null;
  isLoss: boolean;
}

export type ProfitOutcome = { ok: true; result: ProfitResult } | { ok: false; error: string };

/**
 * "12,5", "12.5", "1.234,56" biçimlerini sayıya çevirir. Boş/geçersiz → null.
 * Nokta ve virgül birlikte varsa nokta binlik ayracı sayılır.
 */
export function parseDecimal(raw: string): number | null {
  const text = raw.trim().replace(/\s+/g, "");
  if (text === "") return null;
  const normalized =
    text.includes(",") && text.includes(".") ? text.replace(/\./g, "").replace(",", ".") : text.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

const roundCents = (n: number): number => {
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return r === 0 ? 0 : r;
};

/** Doğrulanmış girdilerden sonuç. Oran ≥ %100 ise başabaş fiyat null olur. */
export function computeProfit(input: ProfitInputs): ProfitResult {
  const rate = input.feePercent / 100;
  const feeAmount = input.salePrice * rate + input.fixedFee;
  const netProfit = input.salePrice - input.cost - input.shipping - feeAmount;
  const marginPercent = input.salePrice > 0 ? (netProfit / input.salePrice) * 100 : 0;
  const fixedCosts = input.cost + input.shipping + input.fixedFee;
  // Yukarı yuvarlanır: gösterilen fiyatta kâr asla eksiye düşmez. 1e-9 payı kayan nokta gürültüsü içindir.
  const breakEvenPrice = rate < 1 ? Math.ceil((fixedCosts / (1 - rate)) * 100 - 1e-9) / 100 : null;
  const roundedNet = roundCents(netProfit);
  return {
    feeAmount: roundCents(feeAmount),
    netProfit: roundedNet,
    marginPercent: roundCents(marginPercent),
    breakEvenPrice: breakEvenPrice === null ? null : roundCents(breakEvenPrice),
    isLoss: roundedNet < 0,
  };
}

function readAmount(raw: string, label: string, opts: { required: boolean; min: number; max: number }): number | string {
  const parsed = parseDecimal(raw);
  if (parsed === null) {
    if (raw.trim() === "" && !opts.required) return 0;
    return raw.trim() === "" ? `${label} alanını doldur.` : `${label} için geçerli bir sayı gir.`;
  }
  if (parsed < 0) return `${label} negatif olamaz.`;
  if (parsed < opts.min) return `${label} sıfırdan büyük olmalı.`;
  if (parsed > opts.max) return `${label} çok büyük; yazım hatası olabilir.`;
  return parsed;
}

/** Form değerlerini doğrular ve hesaplar. Boş komisyon alanı varsayılan oranı kullanır. */
export function calculateEbayProfit(values: ProfitFormValues): ProfitOutcome {
  const cost = readAmount(values.cost, "Ürün maliyeti", { required: true, min: 0, max: MAX_AMOUNT });
  if (typeof cost === "string") return { ok: false, error: cost };

  const salePrice = readAmount(values.salePrice, "eBay satış fiyatı", { required: true, min: 0.01, max: MAX_AMOUNT });
  if (typeof salePrice === "string") return { ok: false, error: salePrice };

  let feePercent = DEFAULT_FEE_PERCENT;
  if (values.feePercent.trim() !== "") {
    const fee = readAmount(values.feePercent, "eBay komisyon oranı", { required: true, min: 0, max: MAX_AMOUNT });
    if (typeof fee === "string") return { ok: false, error: fee };
    if (fee >= 100) return { ok: false, error: "eBay komisyon oranı %100'den küçük olmalı." };
    feePercent = fee;
  }

  const fixedFee = readAmount(values.fixedFee, "Sipariş başına sabit ücret", { required: false, min: 0, max: MAX_AMOUNT });
  if (typeof fixedFee === "string") return { ok: false, error: fixedFee };

  const shipping = readAmount(values.shipping, "Kargo maliyeti", { required: false, min: 0, max: MAX_AMOUNT });
  if (typeof shipping === "string") return { ok: false, error: shipping };

  return { ok: true, result: computeProfit({ cost, salePrice, feePercent, fixedFee, shipping }) };
}
