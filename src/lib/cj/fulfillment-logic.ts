// Shopify siparişini CJ'den otomatik verme — saf kurallar (testli).
//
// Model (sahibin kararı, 2026-10-21 — "2. yol"): müşteri Lean Automation bakiyesine
// para yükler; sipariş gelince sistem sahibin CJ hesabından siparişi verir ve
// tutarı müşterinin bakiyesinden düşer. Bakiyeden izinsiz para harcanmasın diye
// satıcı otomatik siparişi mağaza ayarından AÇMADIKÇA hiçbir sipariş verilmez.

export interface AutoFulfillState {
  autoFulfillEnabled: boolean;
  financialStatus: string | null;
  stockIssueStatus: string | null;
  cancelled: boolean;
}

/** Stok sorunu bu durumlardaysa sipariş verilebilir (sorun kapanmış). */
// "resolved" = satıcı sorunu KENDİSİ çözdü (çoğu zaman siparişi elle verdi) → otomatik
// sipariş ikinci kez vermesin. Yalnız stok geri geldiyse otomatik verilir.
const CLOSED_STOCK_ISSUE = new Set(["restocked"]);

export function isEligibleForAutoFulfill(s: AutoFulfillState): boolean {
  if (!s.autoFulfillEnabled || s.cancelled) return false;
  if (s.financialStatus !== "PAID") return false;
  return s.stockIssueStatus === null || CLOSED_STOCK_ISSUE.has(s.stockIssueStatus);
}

export interface PlannedLine {
  quantity: number;
  storeLineItemId: string | null;
  supplier: { vid: string; logisticName: string | null; fromCountryCode: string | null; sellable: boolean } | null;
}

export type CjOrderPlan =
  | {
      ok: true;
      fromCountryCode: string;
      logisticName: string;
      products: Array<{ vid: string; quantity: number; storeLineItemId: string | null }>;
    }
  | { ok: false; reason: "not_cj" | "out_of_stock" | "mixed_warehouses" | "no_logistics" };

/**
 * Tek CJ siparişi planı. CJ siparişi tek depo + tek kargo yöntemiyle çıkar; tüm
 * kalemler CJ'ye bağlı, stokta ve aynı depodan olmalı — değilse otomatik verilmez
 * (satıcı mevcut elle akışla verir).
 */
export function planCjOrder(lines: readonly PlannedLine[]): CjOrderPlan {
  if (lines.length === 0 || lines.some((l) => l.supplier === null)) return { ok: false, reason: "not_cj" };
  const suppliers = lines.map((l) => l.supplier as NonNullable<PlannedLine["supplier"]>);
  if (suppliers.some((s) => !s.sellable)) return { ok: false, reason: "out_of_stock" };

  const from = suppliers[0].fromCountryCode;
  const logistic = suppliers[0].logisticName;
  if (suppliers.some((s) => s.fromCountryCode !== from)) return { ok: false, reason: "mixed_warehouses" };
  if (!from || !logistic) return { ok: false, reason: "no_logistics" };

  return {
    ok: true,
    fromCountryCode: from,
    logisticName: logistic,
    products: lines.map((l, i) => ({ vid: suppliers[i].vid, quantity: l.quantity, storeLineItemId: l.storeLineItemId })),
  };
}

/** Müşterinin bakiyesinden düşülecek tutar: CJ'nin gerçek sipariş tutarı + hizmet payı (%). */
export function fulfillmentChargeUsd(cjAmountUsd: number, feePct: number): number {
  if (!Number.isFinite(cjAmountUsd) || cjAmountUsd <= 0) {
    throw new Error(`Geçersiz CJ sipariş tutarı: ${cjAmountUsd}`);
  }
  const fee = Number.isFinite(feePct) && feePct > 0 ? feePct : 0;
  return Math.round(cjAmountUsd * (1 + fee / 100) * 100) / 100;
}

/**
 * Sipariş anı kâr kontrolü: müşterinin ödediği (ödeme ücreti düşülmüş) − satıcıdan
 * tahsil edilecek tedarikçi tutarı. Gelir bilinmiyorsa (USD dışı mağaza) kontrol
 * yapılamaz → geçer. Zarar kabul sınırını aşarsa ok=false (satıcıya sorulur).
 */
export function orderProfitCheck(input: {
  revenueUsd: number | null;
  chargeUsd: number;
  paymentFeeRate: number;
  paymentFixedFeeUsd?: number;
  maxLossUsd: number;
}): { ok: boolean; profitUsd: number | null } {
  if (input.revenueUsd === null || !Number.isFinite(input.revenueUsd)) return { ok: true, profitUsd: null };
  const fees = input.revenueUsd * input.paymentFeeRate + (input.paymentFixedFeeUsd ?? 0);
  const profit = Math.round((input.revenueUsd - fees - input.chargeUsd) * 100) / 100;
  return { ok: profit >= -input.maxLossUsd, profitUsd: profit };
}

/**
 * Satıcının onayladığı zarar yeni zararı karşılıyor mu? Küçük oynamalar (CJ kargo
 * kuruşları) yeniden sormaz: %10 ya da $0.50 tolerans (hangisi büyükse).
 */
export function isLossCoveredByApproval(lossUsd: number, approvedLossUsd: number | null): boolean {
  if (approvedLossUsd === null) return false;
  return lossUsd <= approvedLossUsd + Math.max(0.5, approvedLossUsd * 0.1);
}

export interface ShopifyShippingAddress {
  name?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  provinceCode?: string | null;
  province?: string | null;
  zip?: string | null;
  countryCodeV2?: string | null;
  country?: string | null;
  phone?: string | null;
}

export interface CjShippingFields {
  shippingCustomerName: string;
  shippingAddress: string;
  shippingAddress2: string | null;
  shippingCity: string;
  shippingProvince: string;
  shippingZip: string;
  shippingCountryCode: string;
  shippingCountry: string;
  shippingPhone: string | null;
  email: string | null;
}

/**
 * Shopify kargo adresini CJ sipariş alanlarına çevirir. Adres SAKLANMAZ — yalnız
 * sipariş anında Shopify'dan okunup CJ'ye iletilir (GDPR: tutulan müşteri verisi yok).
 */
export function toCjShippingAddress(
  a: ShopifyShippingAddress | null,
  email: string | null
): { ok: true; address: CjShippingFields } | { ok: false; missing: string[] } {
  if (!a) return { ok: false, missing: ["address"] };
  const required: Array<[string, string | null | undefined]> = [
    ["name", a.name],
    ["address1", a.address1],
    ["city", a.city],
    ["province", a.provinceCode || a.province],
    ["zip", a.zip],
    ["countryCode", a.countryCodeV2],
  ];
  const missing = required.filter(([, v]) => !v || !v.trim()).map(([k]) => k);
  if (missing.length > 0) return { ok: false, missing };

  return {
    ok: true,
    address: {
      shippingCustomerName: (a.name as string).trim(),
      shippingAddress: (a.address1 as string).trim(),
      shippingAddress2: a.address2?.trim() || null,
      shippingCity: (a.city as string).trim(),
      shippingProvince: ((a.provinceCode || a.province) as string).trim(),
      shippingZip: (a.zip as string).trim(),
      shippingCountryCode: (a.countryCodeV2 as string).trim(),
      shippingCountry: a.country?.trim() || (a.countryCodeV2 as string).trim(),
      shippingPhone: a.phone?.trim() || null,
      email: email?.trim() || null,
    },
  };
}

/**
 * CJ'ye gönderilen sipariş numarası — aynı deneme için hep aynı (çift sipariş engeli).
 * Önceki CJ siparişi silinmiş/iptal edilmişse deneme numarası artar: aynı numarayla
 * sorgu eski (iptal) siparişi döndürmesin.
 */
export function cjOrderNumberFor(shopifyOrderRowId: string, attempt = 0): string {
  return attempt > 0 ? `LA-${shopifyOrderRowId}-${attempt}` : `LA-${shopifyOrderRowId}`;
}

/** CJ sipariş detayında takip numarası oluştuysa döner. */
export function trackingFromCjOrder(
  detail: { orderStatus?: string | null; trackNumber?: string | null; logisticName?: string | null } | null
): { number: string; company: string | null } | null {
  const number = detail?.trackNumber?.trim();
  if (!number) return null;
  return { number, company: detail?.logisticName?.trim() || null };
}
