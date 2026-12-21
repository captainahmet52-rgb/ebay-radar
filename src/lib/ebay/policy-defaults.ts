// Lean Automation'ın STANDART eBay politikaları — pazar (ülke) başına.
//
// Mağaza bağlanınca satıcının mevcut politikalarına BAKILMAZ; her pazarda bizim
// adımızla (POLICY_NAMES) üç politika + bir depo konumu kurulur ve ilanlar
// yalnız bunları kullanır. Değerleri değiştirmek için tek yer burası.
//
// Bu dosya SAF: ağ/env/DB yok — payload üretimi ve kargo servisi seçimi test edilir.

/** Tüm pazarlarda ortak kurallar (Amazon → eBay dropshipping). */
export const LEAN_POLICY_RULES = {
  /** Kargoya verme süresi (iş günü). Amazon siparişi + teslim için güvenli pay. */
  handlingDays: 2,
  /** Prime ürünler için hızlı kargoya verme süresi (iş günü). */
  handlingDaysFast: 2,
  /** Ücretsiz kargo — kargo bedeli ilan fiyatına dahil. */
  freeShipping: true,
  /** İade süresi (gün). */
  returnDays: 30,
  /** İade kargosunu kim öder. 2026-12-14: ücretsiz iade (alıcı güveni + arama görünürlüğü) → SELLER. */
  returnShippingPayer: "SELLER" as "BUYER" | "SELLER",
  /** Hemen ödeme zorunlu (ödenmemiş sipariş riski yok). */
  immediatePay: true,
} as const;

export const POLICY_NAMES = {
  fulfillment: "Lean Automation - Shipping",
  /** Prime ürünler: aynı ücretsiz kargo, 2 gün kargoya verme. */
  fulfillmentFast: "Lean Automation - Shipping Fast",
  payment: "Lean Automation - Payment",
  return: "Lean Automation - Returns",
} as const;

const CATEGORY_TYPES = [{ name: "ALL_EXCLUDING_MOTORS_VEHICLES" }];

export interface MarketPolicyProfile {
  marketplaceId: string;
  currency: string;
  /** Depo konumu — ürün o ülkedeki Amazon deposundan çıkar. */
  location: { city: string; stateOrProvince: string; country: string };
  /** Tercih sırasıyla yurt içi kargo servis kodları (2 gün hazırlık + servis süresi = 3-5 iş günü). */
  preferredServices: string[];
}

export const MARKET_POLICY_PROFILES: Record<string, MarketPolicyProfile> = {
  EBAY_US: {
    marketplaceId: "EBAY_US",
    currency: "USD",
    location: { city: "Hebron", stateOrProvince: "KY", country: "US" },
    preferredServices: ["ShippingMethodExpress", "ShippingMethodStandard", "USPSGroundAdvantage", "UPSGround", "USPSPriority"],
  },
  EBAY_GB: {
    marketplaceId: "EBAY_GB",
    currency: "GBP",
    location: { city: "Coventry", stateOrProvince: "West Midlands", country: "GB" },
    preferredServices: ["UK_OtherCourier48", "UK_OtherCourier3Days", "UK_OtherCourier", "UK_RoyalMailSecondClassStandard"],
  },
  EBAY_AU: {
    marketplaceId: "EBAY_AU",
    currency: "AUD",
    location: { city: "Sydney", stateOrProvince: "NSW", country: "AU" },
    preferredServices: ["AU_ExpressDelivery", "AU_StandardDelivery", "AU_Regular", "AU_RegularParcelWithTracking"],
  },
  EBAY_DE: {
    marketplaceId: "EBAY_DE",
    currency: "EUR",
    location: { city: "Leipzig", stateOrProvince: "Sachsen", country: "DE" },
    preferredServices: ["DE_DHLPaket", "DE_HermesPaket", "DE_DPDDelivery"],
  },
};

export function policyProfileFor(marketplace: string): MarketPolicyProfile {
  const profile = MARKET_POLICY_PROFILES[marketplace];
  if (!profile) throw new Error(`Desteklenmeyen eBay pazarı: ${marketplace}`);
  return profile;
}

/** Pazar başına sabit depo anahtarı (eBay sınırı: 36 karakter, harf/rakam/-/_). */
export function leanLocationKey(marketplace: string): string {
  return `LEAN-${marketplace}`;
}

// ─── Politika gövdeleri (eBay Sell Account API v1) ────────────────────────────

export function buildPaymentPolicy(p: MarketPolicyProfile) {
  return {
    name: POLICY_NAMES.payment,
    marketplaceId: p.marketplaceId,
    categoryTypes: CATEGORY_TYPES,
    immediatePay: LEAN_POLICY_RULES.immediatePay,
  };
}

/**
 * İade politikası sürümü. Mağazanın Lean iade politikası bu kurala göre doğrulanınca
 * EbayAccount.returnPolicyVersion buna eşitlenir; kural değişirse sayıyı artır → günlük iş
 * tüm mağazalarda politikayı yeniden doğrular. (2 = iade + kargo politikaları, 3–5 iş günü teslimat, 2026-12-21)
 */
export const RETURN_POLICY_VERSION = 2;

export function buildReturnPolicy(p: MarketPolicyProfile, returnDays: number = LEAN_POLICY_RULES.returnDays) {
  return {
    name: POLICY_NAMES.return,
    marketplaceId: p.marketplaceId,
    categoryTypes: CATEGORY_TYPES,
    returnsAccepted: true,
    returnPeriod: { value: returnDays, unit: "DAY" },
    returnShippingCostPayer: LEAN_POLICY_RULES.returnShippingPayer,
    // refundMethod yalnız ABD pazarında geçerli
    ...(p.marketplaceId === "EBAY_US" ? { refundMethod: "MONEY_BACK" } : {}),
  };
}

/** eBay Account API return_policy kaydından okuduğumuz alanlar (GET listesi / PUT gövdesi ortak). */
export interface ExistingReturnPolicy {
  returnsAccepted?: boolean | null;
  returnPeriod?: { value?: number | null; unit?: string | null } | null;
  returnShippingCostPayer?: string | null;
}

export type ReturnPolicyDecision =
  | { update: false }
  | { update: true; reasons: string[]; body: ReturnType<typeof buildReturnPolicy> };

/**
 * Mevcut Lean iade politikası güncel kurala (ücretsiz iade: iade kargosu SATICIDAN, ≥30 gün) uyuyor mu? (saf)
 * Uymuyorsa tam PUT gövdesini döndürür. Daha cömert süre (ör. 60 gün) KISALTILMAZ; iade kapalıysa açılır.
 * Uyuyorsa update:false → idempotent (ikinci çağrıda eBay'ye gidilmez).
 */
export function decideReturnPolicyUpdate(existing: ExistingReturnPolicy, p: MarketPolicyProfile): ReturnPolicyDecision {
  const reasons: string[] = [];
  if (existing.returnsAccepted !== true) reasons.push("iade kapalı");
  if (existing.returnShippingCostPayer !== LEAN_POLICY_RULES.returnShippingPayer) reasons.push("iade kargosunu alıcı ödüyor");
  const days = existing.returnPeriod?.unit === "DAY" ? existing.returnPeriod.value ?? 0 : 0;
  if (days < LEAN_POLICY_RULES.returnDays) reasons.push("iade süresi kısa");
  if (reasons.length === 0) return { update: false };
  return { update: true, reasons, body: buildReturnPolicy(p, Math.max(days, LEAN_POLICY_RULES.returnDays)) };
}

/** Kargo politikası türü: standart veya hızlı/Prime (2026-12-21'den beri ikisi de 2 gün hazırlık). */
export type FulfillmentVariant = "standard" | "fast";

export interface ExistingFulfillmentPolicy {
  handlingTime?: { value?: number | null; unit?: string | null } | null;
  shippingOptions?: Array<{
    optionType?: string | null;
    shippingServices?: Array<{ shippingServiceCode?: string | null; freeShipping?: boolean | null }> | null;
  }> | null;
}

export function buildFulfillmentPolicy(
  p: MarketPolicyProfile,
  shippingServiceCode: string,
  variant: FulfillmentVariant = "standard"
) {
  const fast = variant === "fast";
  return {
    name: fast ? POLICY_NAMES.fulfillmentFast : POLICY_NAMES.fulfillment,
    marketplaceId: p.marketplaceId,
    categoryTypes: CATEGORY_TYPES,
    handlingTime: {
      value: fast ? LEAN_POLICY_RULES.handlingDaysFast : LEAN_POLICY_RULES.handlingDays,
      unit: "DAY",
    },
    shippingOptions: [
      {
        optionType: "DOMESTIC",
        costType: "FLAT_RATE",
        shippingServices: [
          {
            sortOrder: 1,
            shippingServiceCode,
            freeShipping: LEAN_POLICY_RULES.freeShipping,
            shippingCost: { value: "0.00", currency: p.currency },
          },
        ],
      },
    ],
  };
}

export type FulfillmentPolicyDecision =
  | { update: false }
  | { update: true; reasons: string[]; body: ReturnType<typeof buildFulfillmentPolicy> };

export function decideFulfillmentPolicyUpdate(
  existing: ExistingFulfillmentPolicy,
  p: MarketPolicyProfile,
  shippingServiceCode: string,
  variant: FulfillmentVariant = "standard"
): FulfillmentPolicyDecision {
  const reasons: string[] = [];
  const days = variant === "fast" ? LEAN_POLICY_RULES.handlingDaysFast : LEAN_POLICY_RULES.handlingDays;
  if (existing.handlingTime?.value !== days || existing.handlingTime?.unit !== "DAY") {
    reasons.push("kargoya verme süresi güncel değil");
  }
  const options = existing.shippingOptions;
  const services = options?.[0]?.shippingServices;
  if (options?.length !== 1 || options[0]?.optionType !== "DOMESTIC" ||
      services?.[0]?.shippingServiceCode !== shippingServiceCode || services[0]?.freeShipping !== true) {
    reasons.push("yurt içi ücretsiz kargo servisi güncel değil");
  }
  if (reasons.length === 0) return { update: false };
  return { update: true, reasons, body: buildFulfillmentPolicy(p, shippingServiceCode, variant) };
}

/**
 * İlan için kargo politikası seçimi (saf): Prime ürün + hızlı politika varsa hızlı,
 * aksi halde standart. Prime bilinmiyorsa (null/undefined) standart — güvenli taraf.
 */
export function pickFulfillmentPolicyId(
  product: { isPrime?: boolean | null },
  policies: { fulfillmentPolicyId: string; fulfillmentPolicyIdFast?: string | null }
): string {
  if (product.isPrime === true && policies.fulfillmentPolicyIdFast) {
    return policies.fulfillmentPolicyIdFast;
  }
  return policies.fulfillmentPolicyId;
}

export function buildLocation(p: MarketPolicyProfile) {
  return {
    location: { address: { ...p.location } },
    locationTypes: ["WAREHOUSE"],
    name: "Lean Automation Warehouse",
    merchantLocationStatus: "ENABLED",
  };
}

/**
 * Türkiye depo konumu — Türkiye'den açılan hesaplar ilanı TR konumlu listeler.
 * (Ürünler yine Amazon ABD'den gönderilir; kargo politikaları konuma bağlı DEĞİL.)
 * eBay Inventory API: WAREHOUSE için country + (postalCode VEYA city+stateOrProvince) yeterli.
 */
export const TR_LOCATION_KEY = "LEAN-TR";

export function buildTrLocation() {
  return {
    location: { address: { city: "Istanbul", stateOrProvince: "Istanbul", country: "TR" } },
    locationTypes: ["WAREHOUSE"],
    name: "Lean Automation Warehouse TR",
    merchantLocationStatus: "ENABLED",
  };
}

/** Şehir+eyalet çifti reddedilirse yedek: posta kodu ile. */
export function buildTrLocationWithPostal() {
  return {
    location: { address: { postalCode: "34000", country: "TR" } },
    locationTypes: ["WAREHOUSE"],
    name: "Lean Automation Warehouse TR",
    merchantLocationStatus: "ENABLED",
  };
}

// ─── Kargo servisi seçimi ─────────────────────────────────────────────────────

/** GeteBayDetails > ShippingServiceDetails satırının kullandığımız alanları. */
export interface ShippingServiceInfo {
  code: string;
  international: boolean;
  validForSelling: boolean;
  serviceTypes: string[];
  category: string | null;
}

const CATEGORY_RANK = ["STANDARD", "ECONOMY", "EXPEDITED"];
const EXCLUDED = /freight|pickup|collect|letter|envelope|brief|local|outside/i;

/**
 * Pazarın geçerli servis listesinden yurt içi, sabit ücretli bir servis seçer (saf).
 * Önce tercih listesi, sonra STANDARD > ECONOMY > EXPEDITED kategorisi.
 * Liste boşsa (GeteBayDetails başarısız) tercih listesinin ilki.
 */
export function pickShippingService(p: MarketPolicyProfile, services: ShippingServiceInfo[]): string {
  const usable = services.filter(
    (s) =>
      s.validForSelling &&
      !s.international &&
      (s.serviceTypes.length === 0 || s.serviceTypes.includes("Flat")) &&
      !EXCLUDED.test(s.code)
  );
  if (usable.length === 0) return p.preferredServices[0];

  const codes = new Set(usable.map((s) => s.code));
  const preferred = p.preferredServices.find((c) => codes.has(c));
  if (preferred) return preferred;

  for (const cat of CATEGORY_RANK) {
    const hit = usable.find((s) => s.category === cat);
    if (hit) return hit.code;
  }
  return usable[0].code;
}
