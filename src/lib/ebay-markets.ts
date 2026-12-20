/**
 * eBay pazar yerleri — ücret yapısı PAZAR BAŞINA farklıdır.
 * Amazon'daki AMAZON_MARKETS'in eBay karşılığı.
 *
 * Önemli farklar (2026):
 *   US → eBay ücretine KDV yok, düzenleme ücreti yok
 *   UK → eBay ücretlerine %20 KDV (Ağu 2024'ten beri) + %0.35 Düzenleme Ücreti (Regulatory Operating Fee)
 *   DE → eBay ücretlerine %19 KDV + düzenleme ücreti, sipariş ücreti EUR
 *   AU → oranlar GST dahil yayımlanır, sipariş ücreti AUD
 *
 * Etkin ücret = (FVF + düzenleme ücreti) × (1 + ücretKDV)
 * Sipariş başına sabit ücret de yerel parada ve ücretKDV'ye tabidir.
 */

export interface EbayMarketplace {
  key: string;             // EBAY_US (eBay Identity registrationMarketplaceId ile aynı)
  name: string;
  currency: string;        // USD
  symbol: string;
  /** Kategori komisyonu (Product.ebayFeeRate) yoksa kullanılan varsayılan FVF. */
  defaultFvfRate: number;
  /** Sipariş başına sabit ücret — eşik üstü (yerel para, KDV hariç). */
  perOrderFeeHigh: number;
  /** Sipariş başına sabit ücret — eşik altı (yerel para, KDV hariç). */
  perOrderFeeLow: number;
  /** Sabit ücret eşiği (yerel para). */
  perOrderThreshold: number;
  /** eBay ücretlerine binen KDV/GST oranı (US=0, UK=0.20, DE=0.19). */
  feeVatRate: number;
  /** Düzenleme/regülasyon ücreti oranı (UK %0.35; çoğu pazarda 0). */
  regulatoryFeeRate: number;
  /** eBay Inventory API Accept-/Content-Language değeri (BCP47, ör. en-US). */
  locale: string;
}

export const EBAY_MARKETPLACES: Record<string, EbayMarketplace> = {
  EBAY_US: {
    key: "EBAY_US", name: "eBay US", currency: "USD", symbol: "$",
    defaultFvfRate: 0.1325, perOrderFeeHigh: 0.40, perOrderFeeLow: 0.30, perOrderThreshold: 10,
    feeVatRate: 0, regulatoryFeeRate: 0, locale: "en-US",
  },
  EBAY_GB: {
    key: "EBAY_GB", name: "eBay UK", currency: "GBP", symbol: "£",
    defaultFvfRate: 0.129, perOrderFeeHigh: 0.40, perOrderFeeLow: 0.30, perOrderThreshold: 10,
    feeVatRate: 0.20, regulatoryFeeRate: 0.0035, locale: "en-GB",
  },
  EBAY_DE: {
    key: "EBAY_DE", name: "eBay Almanya", currency: "EUR", symbol: "€",
    defaultFvfRate: 0.11, perOrderFeeHigh: 0.45, perOrderFeeLow: 0.35, perOrderThreshold: 10,
    feeVatRate: 0.19, regulatoryFeeRate: 0.004, locale: "de-DE",
  },
  // AU: eBay'in yayımladığı oranlar GST DAHİL (%13.4 + sipariş başı A$0.30) → feeVatRate 0
  EBAY_AU: {
    key: "EBAY_AU", name: "eBay Avustralya", currency: "AUD", symbol: "A$",
    defaultFvfRate: 0.134, perOrderFeeHigh: 0.30, perOrderFeeLow: 0.30, perOrderThreshold: 10,
    feeVatRate: 0, regulatoryFeeRate: 0, locale: "en-AU",
  },
};

export const DEFAULT_EBAY_MARKETPLACE = "EBAY_US";

/**
 * Ürün başına komisyon (DepotProduct.ebayFeeRate) bilinmediğinde platformun kullandığı varsayılan
 * eBay satış komisyonu oranı (0–1). Fiyat motoru, yükleme adayları, örnek fiyat ve herkese açık
 * kâr hesaplama aracı bu TEK değeri kullanır.
 */
export const DEFAULT_EBAY_FEE_RATE = 0.136;

/** Site anahtarından pazar nesnesi (bilinmiyorsa US). */
export function resolveEbayMarketplace(site?: string | null): EbayMarketplace {
  if (site && EBAY_MARKETPLACES[site]) return EBAY_MARKETPLACES[site];
  return EBAY_MARKETPLACES[DEFAULT_EBAY_MARKETPLACE];
}

/**
 * eBay Identity API'nin döndürdüğü registrationMarketplaceId'yi desteklenen
 * anahtara çevirir. Desteklenmeyen pazarsa güvenli varsayılan: EBAY_US.
 */
export function normalizeEbayMarketplaceId(id?: string | null): string {
  if (id && EBAY_MARKETPLACES[id]) return id;
  return DEFAULT_EBAY_MARKETPLACE;
}

/**
 * Şimdilik KAPALI pazarlar. Avrupa (Almanya): şirket/Impressum/KDV hazır olana kadar
 * yeni mağaza bağlanmaz, otomatik yükleme atlanır, tekli/toplu yükleme reddedilir.
 * DE kod yolları SİLİNMEDİ — yalnız bu listeden çıkarınca yeniden açılır.
 */
export const DISABLED_MARKETPLACES: readonly string[] = ["EBAY_DE"];

/** Kapalı pazar için kullanıcıya gösterilen mesaj. */
export const MARKETPLACE_DISABLED_MESSAGE = "Avrupa (Almanya) şimdilik kapalı";

/** Pazar şimdilik kapalı mı? (saf) */
export function isMarketplaceDisabled(marketplace?: string | null): boolean {
  return !!marketplace && DISABLED_MARKETPLACES.includes(marketplace);
}
