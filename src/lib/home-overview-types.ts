// Ana sayfadaki "Genel Bakış" kartının veri biçimi (sunucu ve ekran ortak kullanır).
export const OVERVIEW_PERIODS = ["month", "last_month", "90d"] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number];

/** Bir para birimindeki satışlar. Maliyeti ve kârı bilinen siparişlerde: ciro − maliyet − kesinti = kâr. */
export interface OverviewSales {
  currency: string;
  /** İptal ve iade edilenler hariç */
  orders: number;
  revenue: number;
  cost: number;
  /** eBay ücreti + reklam ücreti */
  fees: number;
  profit: number;
  /** Maliyeti ya da kârı bilinmeyen sipariş sayısı: ciroya girer, maliyet/kesinti/kâra girmez */
  unknown: number;
}

export interface OverviewLimit {
  currency: string;
  qtyUsed: number;
  qtyLimit: number;
  amountUsed: number;
  amountLimit: number;
  /** false = en az bir mağazada eBay'in kalan sayısı yok, ilanlardan hesaplandı */
  exact: boolean;
}

export interface HomeOverview {
  period: OverviewPeriod;
  storeCount: number;
  /** Her zaman bu ay; para birimi başına bir satır */
  limits: OverviewLimit[];
  /** Para birimi başına bir satır; satış yoksa boş dizi */
  sales: OverviewSales[];
  /** Her zaman son 30 gün (eBay raporu); hiç okunmadıysa null */
  traffic: { impressions: number; views: number; ctrPct: number | null; conversionPct: number | null } | null;
  listings: { active: number; uploadedToday: number; automationOn: number };
  autoOrder: { enabled: boolean; balanceUsd: number; waiting: number; placed: number; spentUsd: number };
}
