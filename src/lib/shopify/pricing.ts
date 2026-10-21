// Shopify satış fiyatı hesabı — REKLAM MALİYETLİ.
//
// Amazon'dan farkı: pazar yeri komisyonu YOK (müşterinin kendi mağazası); yalnız
// ödeme işlem ücreti. Ama Shopify'da satış REKLAMLA gelir → fiyat, reklam maliyetini
// karşılayıp hedef net kârı bırakmalı (sahibin kararı, 2026-10-21).
//
// Reklam maliyeti (satış başına):
//   - Ürünün yeterli gerçek verisi varsa (Meta harcaması ÷ Shopify satış adedi) → o
//   - Yoksa tahmini oran: satış fiyatının belli yüzdesi
//
// Tüm oranlar/limitler PLATFORM ayarıdır (satıcı değiştirmez) ve env ile değiştirilir —
// değerler sahiple birlikte belirlenecek; aşağıdaki varsayılanlar başlangıç içindir.

export interface ShopifyPricingConfig {
  /** Reklam SONRASI hedef net kâr (satış fiyatı üzerinden oran) */
  netMarginRate: number;
  /** Ödeme sağlayıcı işlem ücreti oranı (Shopify Payments ~%2.9) */
  paymentFeeRate: number;
  /** Ödeme sağlayıcının işlem başına sabit ücreti (USD, ~$0.30) */
  paymentFixedFeeUsd: number;
  /** Gerçek veri yokken satış başına reklam maliyeti tahmini (satış fiyatı oranı) */
  adCostEstimateRate: number;
  /** Taban fiyat — çok ucuz ürünlerde bile kargo/iade riskini karşılar */
  minPriceUsd: number;
  /** Fiyat maliyetin en fazla bu katı olabilir (pahalı reklam fiyatı uçurmasın) */
  maxPriceMultiple: number;
  /** Gerçek reklam maliyeti için gereken en az satış adedi */
  realAdCostMinOrders: number;
  /** Sipariş anında kabul edilen en fazla zarar (USD) — aşarsa satıcıya sorulur */
  maxOrderLossUsd: number;
}

function pct(raw: string | undefined, fallback: number): number {
  const n = raw === undefined ? NaN : parseFloat(raw);
  return Number.isFinite(n) && n >= 0 && n < 100 ? n / 100 : fallback;
}

function num(raw: string | undefined, fallback: number, min = 0): number {
  const n = raw === undefined ? NaN : parseFloat(raw);
  return Number.isFinite(n) && n >= min ? n : fallback;
}

/** Env'den ayarları okur; geçersiz değerde varsayılana döner. */
export function resolveShopifyPricingConfig(env: Record<string, string | undefined> = process.env): ShopifyPricingConfig {
  const config: ShopifyPricingConfig = {
    netMarginRate: pct(env.SHOPIFY_NET_MARGIN_PCT, 0.2),
    paymentFeeRate: pct(env.SHOPIFY_PAYMENT_FEE_PCT, 0.03),
    paymentFixedFeeUsd: num(env.SHOPIFY_PAYMENT_FIXED_FEE_USD, 0.3),
    adCostEstimateRate: pct(env.SHOPIFY_AD_COST_ESTIMATE_PCT, 0.2),
    minPriceUsd: num(env.SHOPIFY_MIN_PRICE_USD, 9.99),
    maxPriceMultiple: num(env.SHOPIFY_MAX_PRICE_MULTIPLE, 4, 1),
    realAdCostMinOrders: Math.round(num(env.SHOPIFY_REAL_AD_COST_MIN_ORDERS, 5, 1)),
    maxOrderLossUsd: num(env.SHOPIFY_MAX_ORDER_LOSS_USD, 0),
  };
  // Oranların toplamı %90'ı aşarsa formül anlamsızlaşır → güvenli varsayılanlara dön
  if (config.netMarginRate + config.paymentFeeRate + config.adCostEstimateRate > 0.9) {
    return { ...config, netMarginRate: 0.2, paymentFeeRate: 0.03, adCostEstimateRate: 0.2 };
  }
  return config;
}

export const SHOPIFY_PRICING = resolveShopifyPricingConfig();

export interface ShopifyPriceResult {
  salePrice: number;
  totalCostUsd: number;
  /** Satış başına reklam maliyeti (gerçek ya da tahmini) */
  adCostUsd: number;
  adCostSource: "real" | "estimate";
  /** Reklam ÖNCESİ kâr (ödeme ücreti düşülmüş) */
  profitBeforeAdsUsd: number;
  /** Reklam SONRASI tahmini net kâr */
  estimatedProfitUsd: number;
  /** Fiyat üst sınıra takıldı: bu reklam maliyetiyle hedef kâr tutmuyor */
  cappedByMaxPrice: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * maliyet + kargo (+ reklam) → satış fiyatı. Kâr SATIŞ fiyatı üzerinden korunur.
 *   gerçek reklam maliyeti (USD) varsa: fiyat = (maliyet + sabitÜcret + reklam) / (1 - ücret% - marj)
 *   yoksa tahmini oranla:                fiyat = (maliyet + sabitÜcret) / (1 - ücret% - marj - reklamOranı)
 * .99 psikolojik yuvarlama, taban fiyat ve maliyetin en fazla N katı sınırı.
 */
export function calculateShopifyPrice(
  costUsd: number,
  shippingUsd: number = 0,
  opts: { realAdCostUsd?: number | null; config?: ShopifyPricingConfig } = {}
): ShopifyPriceResult {
  const c = opts.config ?? SHOPIFY_PRICING;
  const totalCost = costUsd + shippingUsd;
  const realAd = opts.realAdCostUsd ?? null;
  // Sabit işlem ücreti maliyet gibi davranır (her satışta ödenir)
  const base = totalCost + c.paymentFixedFeeUsd;

  const raw =
    realAd !== null
      ? (base + realAd) / (1 - c.paymentFeeRate - c.netMarginRate)
      : base / (1 - c.paymentFeeRate - c.netMarginRate - c.adCostEstimateRate);
  const cap = totalCost * c.maxPriceMultiple;
  const cappedByMaxPrice = totalCost > 0 && raw > cap;

  // .99'a yuvarla, taban fiyatın altına inme
  const rounded = Math.max(c.minPriceUsd, Math.ceil(cappedByMaxPrice ? cap : raw) - 0.01);
  const adCost = realAd !== null ? realAd : rounded * c.adCostEstimateRate;
  const profitBeforeAds = rounded * (1 - c.paymentFeeRate) - base;

  return {
    salePrice: round2(rounded),
    totalCostUsd: round2(totalCost),
    adCostUsd: round2(adCost),
    adCostSource: realAd !== null ? "real" : "estimate",
    profitBeforeAdsUsd: round2(profitBeforeAds),
    estimatedProfitUsd: round2(profitBeforeAds - adCost),
    cappedByMaxPrice,
  };
}

/**
 * Gerçek satış başına reklam maliyeti: Meta harcaması ÷ satış adedi. Yeterli satış
 * yoksa (istatistik güvenilmez) null → tahmini oran kullanılır. Harcama var ama satış
 * yoksa da null: tek başına "sonsuz maliyet" fiyatı uçurmasın (üst sınır + uyarı ayrı iş).
 */
export function realAdCostPerSale(
  spendUsd: number,
  orders: number,
  config: ShopifyPricingConfig = SHOPIFY_PRICING
): number | null {
  if (!Number.isFinite(spendUsd) || spendUsd <= 0) return null;
  if (orders < config.realAdCostMinOrders) return null;
  return round2(spendUsd / orders);
}
