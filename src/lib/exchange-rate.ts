// Döviz kuru dönüşümü — open.er-api.com, yedeği frankfurter.dev (ikisi de ücretsiz, key gerektirmez)

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 saat
/** Kaynaklar çökükken her fiyat hesabı zaman aşımı beklemesin. */
const RETRY_AFTER_MS = 5 * 60 * 1000;

// ── Desteklenen para birimleri (Amazon market'leri ile eşleşir) ──
export const SUPPORTED_CURRENCIES = [
  "USD",
  "GBP",
  "EUR",
  "CAD",
  "TRY",
  "AUD",
] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

interface RateCache {
  rates: Record<string, number>;
  fetchedAt: number;
}

let cache: RateCache | null = null;
let retryAt = 0;

/** Bayat kur uyarısı — süreç başına bir kez admin'e bildir (spam olmasın). */
let staleNotified = false;

async function notifyStaleRatesOnce(detail: string): Promise<void> {
  if (staleNotified) return;
  staleNotified = true;
  try {
    const { notifyExchangeRateStale } = await import("@/lib/admin-notify");
    await notifyExchangeRateStale(detail);
  } catch {
    // bildirim hatası kur akışını asla düşürmez
  }
}

function validRates(rates: unknown): rates is Record<string, number> {
  if (!rates || typeof rates !== "object") return false;
  const values = rates as Record<string, unknown>;
  return SUPPORTED_CURRENCIES.every((currency) =>
    typeof values[currency] === "number" && Number.isFinite(values[currency]) && values[currency] > 0
  );
}

/** Son alınan gerçek kur: önce bellek, yoksa veritabanı (yeniden başlatmada bellek boşalır). */
async function lastRealRates(): Promise<RateCache | null> {
  if (cache) return cache;
  try {
    const { getOps } = await import("@/lib/ops/settings");
    const stored = await getOps<RateCache | null>("fx.usd", null);
    if (stored && validRates(stored.rates) && Number.isFinite(stored.fetchedAt)) {
      cache = stored;
      return stored;
    }
  } catch (err) {
    console.warn("[exchange-rate] Kayıtlı kur okunamadı:", err);
  }
  return null;
}

/** Elde gerçek kur hiç yoksa hata verir: yanlış fiyat yazmaktansa iş beklesin. */
async function failedRound(): Promise<Record<string, number>> {
  const last = await lastRealRates();
  if (last) {
    const ageHours = Math.max(0, Math.floor((Date.now() - last.fetchedAt) / 3_600_000));
    if (Date.now() - last.fetchedAt >= 24 * 60 * 60 * 1000) {
      await notifyStaleRatesOnce(`Fiyatlar ${ageHours} saat önceki gerçek kurla hesaplanıyor.`);
    }
    return last.rates;
  }
  await notifyStaleRatesOnce("Hiç gerçek kur alınamadı; kur gereken fiyatlamalar bekletiliyor.");
  throw new Error("Döviz kuru alınamadı — sonra tekrar denenecek");
}

async function fetchRates(): Promise<Record<string, number>> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.rates;
  if (Date.now() < retryAt) return failedRound();

  const sources = [
    "https://open.er-api.com/v6/latest/USD",
    "https://api.frankfurter.dev/v1/latest?base=USD",
  ];
  for (const url of sources) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { rates?: Record<string, number> };
      const rates = { ...data.rates, USD: 1 }; // frankfurter USD'yi listelemez
      if (!validRates(rates)) throw new Error("Geçersiz kur yanıtı");
      const fresh = { rates, fetchedAt: Date.now() };
      cache = fresh;
      staleNotified = false; // canlı kur döndü → bir sonraki kesintide yeniden uyarabil
      retryAt = 0;
      try {
        const { setOps } = await import("@/lib/ops/settings");
        await setOps("fx.usd", fresh);
      } catch (err) {
        console.warn("[exchange-rate] Kur kaydedilemedi:", err);
      }
      return rates;
    } catch (err) {
      console.warn(`[exchange-rate] Kaynak başarısız (${url}):`, err);
    }
  }
  retryAt = Date.now() + RETRY_AFTER_MS;
  return failedRound();
}

// Amazon marketplace → para birimi
// Desteklenen pazarlar: US/UK/DE/FR/IT/ES/CA/TR/AU.
export const MARKET_CURRENCY: Record<string, SupportedCurrency> = {
  US: "USD", // amazon.com
  UK: "GBP", // amazon.co.uk
  DE: "EUR", // amazon.de
  FR: "EUR", // amazon.fr
  IT: "EUR", // amazon.it
  ES: "EUR", // amazon.es
  CA: "CAD", // amazon.ca
  TR: "TRY", // amazon.com.tr
  AU: "AUD", // amazon.com.au
};

// eBay site → para birimi
export const EBAY_SITE_CURRENCY: Record<string, SupportedCurrency> = {
  EBAY_US: "USD",
  EBAY_GB: "GBP",
  EBAY_DE: "EUR",
  EBAY_FR: "EUR",
  EBAY_IT: "EUR",
  EBAY_ES: "EUR",
  EBAY_CA: "CAD",
  EBAY_AU: "AUD",
};

/**
 * Bir para birimini diğerine çevirir.
 * Aynı para birimi ise dönüşüm yapmaz.
 */
export async function convertCurrency(
  amount: number,
  from: string,
  to: string
): Promise<number> {
  if (from === to) return amount;

  const rates = await fetchRates();

  // Tüm kurlar USD bazlı — from → USD → to
  const fromRate = rates[from];
  const toRate = rates[to];

  if (!fromRate || !toRate) {
    throw new Error(`Bilinmeyen para birimi: ${from} veya ${to}`);
  }

  const usdAmount = amount / fromRate;
  return usdAmount * toRate;
}
