// "Tedarikçiler" paneli için saf kurallar (Ürünlerim → ürün altı buton).
// Satıcı kendi ürününün AliExpress / CJ seçeneklerini görür ve CJ'de arama ister.
import { isCjDataFresh } from "./logic";

/** Satıcı başına günlük elle sourcing talebi — CJ'nin günlük kotası tüm sistemde ortak. */
export const MANUAL_SOURCING_DAILY_LIMIT_PER_USER = 10;

/** Bu durumlardaki talep yeniden istenebilir (ilk talep ya da başarısız olmuş). */
const REQUESTABLE = new Set([null, "failed", "submit_failed"]);

export function canRequestSourcing(status: string | null): boolean {
  return REQUESTABLE.has(status);
}

export type SourcingState = "none" | "queued" | "searching" | "found" | "not_found";

/** Ham talep durumunu satıcının göreceği duruma çevirir. */
export function sourcingStateOf(status: string | null): SourcingState {
  switch (status) {
    case null:
      return "none";
    case "queued":
      return "queued";
    case "pending":
      return "searching";
    case "found":
      return "found";
    case "submit_failed":
      // Gönderim hatası satıcıya "bulunamadı" gibi gösterilmez — sistem yeniden dener
      return "queued";
    default:
      return "not_found";
  }
}

export interface SupplierOption {
  provider: "aliexpress" | "cj";
  id: string | null;
  costUsd: number | null;
  shippingUsd: number | null;
  totalUsd: number | null;
  shippingDays: string | null;
  fromCountryCode: string | null;
  stockStatus: string;
  stockQty: number | null;
  active: boolean;
  /** CJ verisi eski/hatalıysa satılabilir sayılmaz (sistem de saymaz) */
  stale: boolean;
}

interface AliInput {
  aliCostUsd: number | null;
  aliShippingUsd: number | null;
  aliStockStatus: string;
  aliStockQty: number | null;
}

interface CjInput {
  id: string;
  costUsd: number;
  shippingUsd: number | null;
  shippingDays: string | null;
  fromCountryCode: string | null;
  stockStatus: string;
  stockQty: number;
  lastCheckedAt: Date | null;
  lastError: string | null;
}

function total(cost: number | null, shipping: number | null): number | null {
  if (cost === null) return null;
  return Math.round((cost + (shipping ?? 0)) * 100) / 100;
}

/**
 * AliExpress + CJ seçeneklerini tek listede döner; aktif olan (Shopify'ın şu an
 * sattığı kaynak) işaretlenir. activeSupplierId null = AliExpress.
 */
export function buildSupplierOptions(
  ali: AliInput,
  cj: CjInput[],
  activeSupplierId: string | null,
  now: Date = new Date()
): SupplierOption[] {
  const aliOption: SupplierOption = {
    provider: "aliexpress",
    id: null,
    costUsd: ali.aliCostUsd,
    shippingUsd: ali.aliShippingUsd,
    totalUsd: total(ali.aliCostUsd, ali.aliShippingUsd),
    shippingDays: null,
    fromCountryCode: null,
    stockStatus: ali.aliStockStatus,
    stockQty: ali.aliStockQty,
    active: activeSupplierId === null,
    stale: false,
  };
  const cjOptions = cj.map<SupplierOption>((s) => {
    const stale = !isCjDataFresh(s.lastCheckedAt, s.lastError, now);
    return {
      provider: "cj",
      id: s.id,
      costUsd: s.costUsd,
      shippingUsd: s.shippingUsd,
      totalUsd: total(s.costUsd, s.shippingUsd),
      shippingDays: s.shippingDays,
      fromCountryCode: s.fromCountryCode,
      stockStatus: stale ? "out" : s.stockStatus,
      stockQty: stale ? 0 : s.stockQty,
      active: s.id === activeSupplierId,
      stale,
    };
  });
  return [aliOption, ...cjOptions];
}
