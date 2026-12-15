/**
 * Takip kodu çevirme — AliExpress (Cainiao/YunExpress) numarasını eBay/Amazon'un
 * kabul edeceği GEÇERLİ son-mil kargo numarasına (USPS/FedEx vb.) çevirir.
 *
 * SAHİP KARARI: çevirme sağlayıcısı ürün'den kalıcı olarak kaldırıldı. Çevirme KAPALI;
 * kapalıyken ÜCRET ALINMADAN hemen reddedilir (TrackingConversionDisabledError).
 * Takip numarası elle ya da eklentiden girilir (fulfill-order.setOrderTracking).
 */

// Aquiline bağlanınca sağlayıcı buraya eklenecek
export function isTrackingConversionEnabled(): boolean {
  return false;
}

/** Takip çevirme kapalı — ücret alınmaz, numara elle girilmeli. */
export class TrackingConversionDisabledError extends Error {
  constructor() {
    super("Takip numarası çevirme şu an kapalı — takip numarasını elle ya da eklentiden gir");
    this.name = "TrackingConversionDisabledError";
  }
}

/** Çevirme başına kullanıcıdan düşülecek ücret (USD). 10 TL ≈ $0.43. */
export const TRACKING_CONVERSION_FEE_USD = 0.43;

/** Varış adresi ipuçları (sağlayıcıdan bağımsız). */
export interface TrackingDestination {
  city?: string;
  state?: string;
  zip?: string;
  country?: string; // varsayılan US
}

export interface TrackingConversion {
  carrierCode: string;   // ör. "usps", "fedex"
  trackingNumber: string;
  delivered: boolean;
}

export function isTrackingProviderConfigured(): boolean {
  return isTrackingConversionEnabled();
}

/**
 * Sipariş için eBay/Amazon'un kabul edeceği GEÇERLİ takip numarası üretir.
 * Şu an sağlayıcı yok → her zaman TrackingConversionDisabledError fırlatır
 * (ücret alınmadan; çağıranlar ücreti bu çağrıdan ÖNCE değil, kapı kontrolünden sonra alır).
 *
 * @throws TrackingConversionDisabledError
 */
export async function convertTracking(
  _aliTrackingNo: string,
  _destination?: TrackingDestination
): Promise<TrackingConversion> {
  throw new TrackingConversionDisabledError();
}
