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

// ─── Auto order v2: "önce gör, sonra çek" ────────────────────────────────────
// Bot ödeme sayfasında GERÇEK toplamı görür, sunucu bu kurala göre karar verir,
// para o an cüzdandan çekilir, ancak ondan sonra "Siparişi ver"e basılır.
//
//   toplam ≤ sınır                     → müşteri gerçek toplamı öder
//   toplam > sınır × 1.30              → bot VERMEZ, iş Kaptan'a düşer
//   sınır < toplam ≤ sınır × 1.30:
//     ürüne >24 sa bakılmamış          → hata bizim: müşteri sınırı öder, farkı şirket karşılar
//     ürüne ≤24 sa içinde bakılmış     → fiyat yeni artmış: müşteri gerçek toplamı öder
//
// "Sınır" = bilinen Amazon fiyatı × 1.15 + 1.50 (vergi/kargo payı, sitenin para birimi).

/** Fiyat bu orandan fazla artmışsa bot siparişi vermez (Kaptan karar verir). */
export const ESCALATE_OVER_RATIO = 1.3;
/** Ürüne bundan uzun süredir bakılmamışsa fiyat farkı stok kontrol hatası sayılır. */
export const STALE_CHECK_MS = 24 * 60 * 60 * 1000;

export function limitForPrice(price: number): number {
  return roundUsd(price * (1 + TAX_SHIPPING_RATE) + FLAT_BUFFER_USD);
}

export interface ChargeInput {
  /** Ödeme sayfasındaki toplam (sitenin para birimi). */
  totalLocal: number;
  /** Ürünün sistemdeki son Amazon fiyatı (sitenin para birimi). */
  knownPriceLocal: number;
  /** Ürüne en son ne zaman bakıldı (stok kontrol). */
  lastCheckedAt: Date | null;
  /** 1 birim yerel para = kaç USD (US için 1). */
  usdPerLocal: number;
  now?: Date;
}

export type ChargeDecision =
  | { action: "escalate"; reason: string; limitLocal: number }
  | {
      action: "charge";
      chargeUsd: number;
      absorbedUsd: number;
      totalUsd: number;
      limitLocal: number;
      rule: "within_limit" | "stale_check_we_pay" | "fresh_price_rise";
    };

/**
 * allowOverCap: Kaptan %30 üstü fiyata rağmen ELLE aldıysa sınır uygulanmaz; 24 saat kuralı
 * yine geçerlidir (bakılmamışsa farkı Lean öder, bakılmışsa müşteri).
 */
export function decideCharge(input: ChargeInput, opts: { allowOverCap?: boolean } = {}): ChargeDecision {
  const now = input.now ?? new Date();
  const limitLocal = limitForPrice(input.knownPriceLocal);
  const toUsd = (n: number) => roundUsd(n * input.usdPerLocal);
  const totalUsd = toUsd(input.totalLocal);

  if (input.totalLocal <= limitLocal) {
    return { action: "charge", chargeUsd: roundUsd(totalUsd + ORDER_BOT_FEE_USD), absorbedUsd: 0, totalUsd, limitLocal, rule: "within_limit" };
  }
  if (!opts.allowOverCap && input.totalLocal > limitLocal * ESCALATE_OVER_RATIO) {
    const pct = Math.round((input.totalLocal / limitLocal - 1) * 100);
    return { action: "escalate", reason: `Fiyat beklenenden %${pct} yüksek (%30 sınırı aşıldı)`, limitLocal };
  }
  const stale = !input.lastCheckedAt || now.getTime() - input.lastCheckedAt.getTime() > STALE_CHECK_MS;
  if (stale) {
    const limitUsd = toUsd(limitLocal);
    return {
      action: "charge",
      chargeUsd: roundUsd(limitUsd + ORDER_BOT_FEE_USD),
      absorbedUsd: roundUsd(totalUsd - limitUsd),
      totalUsd,
      limitLocal,
      rule: "stale_check_we_pay",
    };
  }
  return { action: "charge", chargeUsd: roundUsd(totalUsd + ORDER_BOT_FEE_USD), absorbedUsd: 0, totalUsd, limitLocal, rule: "fresh_price_rise" };
}

// ─── Yüksek toplam onayı + geç tahsilat ─────────────────────────────────────

/** Kaptan'ın girdiği toplam, sınırın bu katından büyükse "doğru mu?" onayı istenir. */
export const HIGH_TOTAL_RATIO = 2;

/** Para birimi / basamak hatasını yakalar (ör. £ yerine $ ya da fazladan sıfır). */
export function needsHighTotalConfirm(totalLocal: number, limitLocal: number): boolean {
  return limitLocal > 0 && totalLocal > HIGH_TOTAL_RATIO * limitLocal;
}

export interface LateChargeInput {
  /** Kaptan'ın girdiği gerçek toplam (yoksa null → sınır tahsil edilir). */
  totalLocal: number | null;
  knownPriceLocal: number | null | undefined;
  lastCheckedAt: Date | null;
  usdPerLocal: number;
  now?: Date;
}

export type LateChargePlan =
  | { kind: "unknown" }
  | { kind: "charge"; basis: "total" | "limit"; chargeUsd: number; absorbedUsd: number; totalUsd: number; limitLocal: number };

/**
 * Siparişte ücret çekilmeden "verildi" olan siparişin sonradan tahsilatı.
 * Toplam biliniyorsa Kaptan kuralıyla (sınır üstü serbest), bilinmiyorsa SINIR tutarı üzerinden;
 * fiyat da yoksa "unknown" (tutarı elle belirlemek gerekir).
 */
export function planLateCharge(input: LateChargeInput): LateChargePlan {
  const price = typeof input.knownPriceLocal === "number" && input.knownPriceLocal > 0 ? input.knownPriceLocal : null;
  const base = { lastCheckedAt: input.lastCheckedAt, usdPerLocal: input.usdPerLocal, now: input.now };
  if (input.totalLocal !== null && input.totalLocal > 0) {
    const d = decideCharge({ ...base, totalLocal: input.totalLocal, knownPriceLocal: price ?? input.totalLocal }, { allowOverCap: true });
    if (d.action !== "charge") return { kind: "unknown" };
    return { kind: "charge", basis: "total", chargeUsd: d.chargeUsd, absorbedUsd: d.absorbedUsd, totalUsd: d.totalUsd, limitLocal: d.limitLocal };
  }
  if (price === null) return { kind: "unknown" };
  const d = decideCharge({ ...base, totalLocal: limitForPrice(price), knownPriceLocal: price });
  if (d.action !== "charge") return { kind: "unknown" };
  return { kind: "charge", basis: "limit", chargeUsd: d.chargeUsd, absorbedUsd: d.absorbedUsd, totalUsd: d.totalUsd, limitLocal: d.limitLocal };
}
