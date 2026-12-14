// Paket özellik listeleri — dashboard fiyat sayfaları, Pro+ kartı ve herkese açık /fiyatlar
// sayfası aynı metinleri buradan kullanır (tek kaynak, saf fonksiyonlar).

export interface PlanLimits {
  readonly productLimit: number;
  readonly uploadDailyLimit: number;
}

function limitLines(plan: PlanLimits): string[] {
  return [
    `${plan.productLimit.toLocaleString("tr-TR")} ürün yükleme limiti`,
    `Günlük ${plan.uploadDailyLimit.toLocaleString("tr-TR")} otomatik yükleme`,
  ];
}

/** Limitten bağımsız eBay özellikleri (Pro+ kartı da bunu kullanır). */
export const EBAY_STATIC_FEATURES: readonly string[] = [
  "Toplu ASIN yükleme + ASIN Grabber (Chrome)",
  "15 dk'ya kadar stok & fiyat takibi",
  "Otomatik repricer (belirlediğin kâr marjını korur)",
  "Sipariş-anı canlı doğrulama",
  "Oversell (fazla satış) koruması",
  "Sınırsız takip kodu",
  "Sipariş + ürün yöneticisi",
  "US + UK + Almanya pazarları",
  "Canlı destek",
];

/** Limitten bağımsız Amazon özellikleri. */
export const AMAZON_STATIC_FEATURES: readonly string[] = [
  "AliExpress → Amazon otomatik oto-yükleme",
  "Pazar başına özel kâr marjı",
  "Amazon radar ile sürekli yeni ürün keşfi",
  "Satışta otomatik AliExpress sipariş (oto-buy)",
  "Sipariş + takip kodu yöneticisi",
  "US + UK + BAE + Suudi pazarları",
  "Canlı destek",
];

export function ebayPlanFeatures(plan: PlanLimits): string[] {
  return [...limitLines(plan), ...EBAY_STATIC_FEATURES];
}

export function amazonPlanFeatures(plan: PlanLimits): string[] {
  return [...limitLines(plan), ...AMAZON_STATIC_FEATURES];
}
