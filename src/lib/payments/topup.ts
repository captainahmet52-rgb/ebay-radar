// Bakiye yükleme (cüzdan top-up) — ödeme sağlayıcısından bağımsız soyutlama.
// Sağlayıcı (Stripe / Paddle / Lemon Squeezy / vb.) seçilince yalnızca
// getTopUpProvider() içinde ilgili uygulamayı döndürmek yeterli; API ve UI değişmez.

export const MIN_TOPUP_USD = 10;
/** İş kuralı değil, yazım hatası koruması: tek seferde en fazla. */
export const MAX_TOPUP_USD = 10_000;

export interface TopUpProvider {
  id: string;
  createCheckout(args: { userId: string; amountUsd: number }): Promise<{ url: string }>;
}

export type TopUpValidation = { ok: true; amountUsd: number } | { ok: false; error: string };

/** Yükleme tutarını doğrular (en çok 2 ondalık, MIN..MAX). Saf fonksiyon. */
export function validateTopUpAmount(n: unknown): TopUpValidation {
  if (typeof n !== "number" || !Number.isFinite(n)) {
    return { ok: false, error: "Geçerli bir tutar gir." };
  }
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
    return { ok: false, error: "Tutar en fazla 2 ondalık basamak içerebilir." };
  }
  if (n < MIN_TOPUP_USD) {
    return { ok: false, error: `En az $${MIN_TOPUP_USD} yükleyebilirsin.` };
  }
  if (n > MAX_TOPUP_USD) {
    return {
      ok: false,
      error: `Tek seferde en fazla $${MAX_TOPUP_USD.toLocaleString("en-US")} yüklenebilir.`,
    };
  }
  return { ok: true, amountUsd: n };
}

/** Yapılandırılmış ödeme sağlayıcısı; henüz bağlı değil → null. */
export function getTopUpProvider(): TopUpProvider | null {
  return null;
}

const TYPE_LABELS: Record<string, string> = {
  topup: "Yükleme",
  refund: "İade",
  adjustment: "Düzeltme",
  ad_video: "Harcama · Reklam videosu",
  competitor_ads: "Harcama · Rakip analizi",
  order_purchase: "Harcama · Sipariş botu",
  tracking_conversion: "Harcama · Takip çevirme",
};

/** CreditTransaction.type → Türkçe etiket (bilinmeyen tür: ham değer). */
export function transactionTypeLabel(type: string, amountUsd: number): string {
  const known = TYPE_LABELS[type];
  if (known) return known;
  if (amountUsd < 0) return type ? `Harcama · ${type}` : "Harcama";
  return type || "Hareket";
}
