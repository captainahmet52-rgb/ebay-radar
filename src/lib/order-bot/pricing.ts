// Sipariş botu para hesabı (saf, test edilebilir).
//
// Bot şirketin Amazon hesabı + kartıyla alır; para ÖNCE müşterinin cüzdanından
// ayrılır (provizyon). Amazon toplamı (vergi + kargo dahil) siparişten önce
// bilinmediği için ürün fiyatının üstüne pay bırakılır; bot ödeme sayfasında
// toplam bu sınırı aşarsa siparişi VERMEZ. Sipariş verilince gerçek tutar +
// hizmet bedeli düşülür, artan iade edilir.

/** Sipariş başına hizmet bedeli (USD). */
export const ORDER_BOT_FEE_USD = 1;

/** Vergi + kargo payı: ürün fiyatının %15'i + sabit $1.50. */
const TAX_SHIPPING_RATE = 0.15;
const FLAT_BUFFER_USD = 1.5;

export function roundUsd(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface BotReserve {
  /** Bot ödeme sayfasında Amazon toplamı bundan büyükse siparişi vermez. */
  maxAmazonTotalUsd: number;
  /** Cüzdandan ayrılan tutar = azami Amazon toplamı + hizmet bedeli. */
  reserveUsd: number;
}

/** Ürünün bilinen Amazon fiyatından provizyon tutarı. Fiyat yoksa/geçersizse null. */
export function reserveFor(amazonPriceUsd: number | null | undefined): BotReserve | null {
  if (typeof amazonPriceUsd !== "number" || !Number.isFinite(amazonPriceUsd) || amazonPriceUsd <= 0) return null;
  const maxAmazonTotalUsd = roundUsd(amazonPriceUsd * (1 + TAX_SHIPPING_RATE) + FLAT_BUFFER_USD);
  return { maxAmazonTotalUsd, reserveUsd: roundUsd(maxAmazonTotalUsd + ORDER_BOT_FEE_USD) };
}

export interface BotSettlement {
  /** Müşteriden alınan nihai tutar (Amazon toplamı + hizmet bedeli). */
  finalChargeUsd: number;
  /** >0: müşteriye iade, <0: müşteriden ek tahsilat. */
  refundUsd: number;
}

/** Sipariş verildikten sonra provizyonu gerçek tutarla eşitler. */
export function settle(reserveUsd: number, amazonTotalUsd: number): BotSettlement {
  const finalChargeUsd = roundUsd(amazonTotalUsd + ORDER_BOT_FEE_USD);
  return { finalChargeUsd, refundUsd: roundUsd(reserveUsd - finalChargeUsd) };
}
