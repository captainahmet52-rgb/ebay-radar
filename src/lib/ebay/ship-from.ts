// "Ürünler hangi konumdan listelensin?" — SAF mantık (DB/API yok, kolay test edilir).
//
// İş kuralı: Türkiye'den açılan eBay hesapları TR konumlu listelenir; ABD konumu ancak eBay
// ara depo belgesini (ya da ABD şirketini) onaylayınca açılır. Ürünler HER DURUMDA Amazon
// ABD'den gönderilir — kargo/iade/ödeme politikaları konuma göre DEĞİŞMEZ. Yalnız offer'ın
// merchantLocationKey'i TR ↔ US seçilir.
//
// Test akışı (DB + eBay çağrıları): ship-from-test.ts

export type ShipFrom = "US" | "TR" | "OWN";
export type ShipFromMode = "auto" | "us" | "tr" | "own";

export const SHIP_FROM_MODES: readonly ShipFromMode[] = ["auto", "us", "tr", "own"];

export function parseShipFromMode(v: unknown): ShipFromMode | null {
  return typeof v === "string" && (SHIP_FROM_MODES as readonly string[]).includes(v) ? (v as ShipFromMode) : null;
}

/**
 * Hangi konumdan listelenecek? us→US, tr→TR, auto→ hesap ABD'de kayıtlıysa ya da test geçtiyse (true) US, aksi TR.
 * Bilinmeyen mod değeri auto gibi davranır (güvenli taraf: TR).
 */
export function resolveShipFrom(account: { shipFromMode: string; canListFromUs: boolean | null }): ShipFrom {
  if (account.shipFromMode === "us") return "US";
  if (account.shipFromMode === "tr") return "TR";
  if (account.shipFromMode === "own") return "OWN";
  return account.canListFromUs === true ? "US" : "TR";
}

/** ABD'de kayıtlı hesap + ABD pazarı → ABD konumu test ilanına gerek kalmadan açılır. */
export function isUsRegisteredStore(marketplace: string, registrationCountry: string | null | undefined): boolean {
  return marketplace === "EBAY_US" && registrationCountry === "US";
}

/** Seçilen konuma karşılık gelen anahtar; TR anahtarı yoksa null (sessizce US'ye DÜŞMEZ). */
export function pickOfferLocationKey(shipFrom: ShipFrom, keys: { us: string; tr: string | null; own?: string | null }): string | null {
  return shipFrom === "US" ? keys.us : shipFrom === "TR" ? keys.tr : keys.own ?? null;
}

const DAY_MS = 24 * 3600 * 1000;

/** Eksik TR konumu için kurulum tamamlamayı en fazla günde 1 kez dene (saf). */
export function needsSetupBackfill(
  account: { merchantLocationKeyTr: string | null; policiesCheckedAt: Date | null },
  now: Date = new Date()
): boolean {
  if (account.merchantLocationKeyTr) return false;
  if (!account.policiesCheckedAt) return true;
  return now.getTime() - account.policiesCheckedAt.getTime() > DAY_MS;
}

/** Amerika testi mağaza başına günde en fazla 1 kez (saf). */
export function usTestCooldown(usTestAt: Date | null, now: Date = new Date()): { allowed: boolean; retryAfterMs: number } {
  if (!usTestAt) return { allowed: true, retryAfterMs: 0 };
  const left = usTestAt.getTime() + DAY_MS - now.getTime();
  return left > 0 ? { allowed: false, retryAfterMs: left } : { allowed: true, retryAfterMs: 0 };
}

// ─── eBay hata sınıflandırması ────────────────────────────────────────────────

export interface ClassifiedPublishError {
  kind: "location_rejected" | "other";
  /** eBay errorId (varsa) — kullanıcıya gösterilir */
  errorId?: number;
  /** Kısa İngilizce eBay mesajı (log/özet için, 200 karaktere kesilmiş) */
  detail: string;
}

interface EbayErrorItem {
  errorId?: number;
  message?: string;
  longMessage?: string;
}

/** EbayClient hata mesajı "... — {json}" biçimindedir; json içindeki errors[] çıkarılır. */
export function parseEbayErrors(err: unknown): { errors: EbayErrorItem[]; raw: string } {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const start = raw.indexOf("{");
  if (start >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(start)) as { errors?: EbayErrorItem[] };
      if (Array.isArray(parsed.errors)) return { errors: parsed.errors, raw };
    } catch {
      /* JSON değil — ham metin */
    }
  }
  return { errors: [], raw };
}

// Konuma ilişkin ifade
const LOCATION_RE = /\blocation\b|ship(?:s|ping)? from|located in/i;
// "izin yok / kısıt" ifadesi
const RESTRICT_RE = /not (?:allowed|permitted|supported|eligible|authori[sz]ed|available)|restrict|prohibit|cannot (?:be )?list|can't (?:be )?list|unable to list|not registered|only (?:be )?list|must be located|not a valid country/i;
// Bizim yapılandırma/politika sorunları — eBay'in "izin vermiyorum" kararı DEĞİL
const NOT_A_PERMISSION_RE = /not found|does not exist|doesn't exist|disabled|missing|required|polic(?:y|ies)|shipping region|ship.?to|invalid (?:merchant|location) ?key/i;

function isLocationRejection(e: EbayErrorItem): boolean {
  const text = `${e.message ?? ""} ${e.longMessage ?? ""}`;
  if (!LOCATION_RE.test(text)) return false;
  if (!RESTRICT_RE.test(text)) return false;
  return !NOT_A_PERMISSION_RE.test(text);
}

/**
 * Yayın hatası eBay'in "bu konumdan listeleyemezsin" kararı mı? MUHAFAZAKÂR: yalnız
 * errors[] içinde (warnings değil) hem konuma hem izin/kısıta işaret eden, bizim
 * yapılandırma sorunu olmayan bir madde varsa location_rejected. Şüphede other.
 */
export function classifyPublishError(err: unknown): ClassifiedPublishError {
  const { errors, raw } = parseEbayErrors(err);
  const hit = errors.find(isLocationRejection);
  if (hit) {
    return {
      kind: "location_rejected",
      errorId: typeof hit.errorId === "number" ? hit.errorId : undefined,
      detail: `${hit.message ?? hit.longMessage ?? ""}`.slice(0, 200),
    };
  }
  const first = errors[0];
  return { kind: "other", errorId: first?.errorId, detail: (first?.message ?? raw).slice(0, 200) };
}

// ─── Kullanıcıya dönük metinler (Türkçe) ──────────────────────────────────────

export const US_TEST_OK = "Amerika çıkışı açık";
export const US_REGISTERED_OK = "Amerika çıkışı açık — hesap Amerika'da kayıtlı (otomatik algılandı)";

export function usTestRejectedText(errorId?: number): string {
  const code = errorId !== undefined ? ` (eBay hata kodu ${errorId})` : "";
  return `eBay henüz Amerika konumuna izin vermiyor${code} — ara depo belgen onaylanınca tekrar dene`;
}

export function usTestIncompleteText(detail: string): string {
  return `Test tamamlanamadı: ${detail}`.slice(0, 300);
}
