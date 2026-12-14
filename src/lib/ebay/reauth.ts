// eBay mağaza bağlantısı koptu (refresh token ölü) — SAF parçalar (DB/ağ yok, test edilebilir).
// İşaretleme + bildirim: reauth-mark.ts. Token/gövde verisi mesajlara ASLA konmaz.

/** Hesaba yazılan kısa sebep (token verisi yok). */
export const REAUTH_REASON = "eBay yenileme anahtarı geçersiz (invalid_grant) — mağazayı yeniden bağlamak gerekiyor";

/** Token yenilemede eBay "bu mağaza artık yetkisiz" dedi → yeniden bağlanmadan düzelmez. */
export class EbayReauthRequiredError extends Error {
  constructor(message: string = REAUTH_REASON) {
    super(message);
    this.name = "EbayReauthRequiredError";
  }
}

/** eBay token yenilemesi 400 + invalid_grant mı? (401/5xx/invalid_scope geçici veya başka sorundur → false) */
export function isInvalidGrant(status: number, body: string): boolean {
  if (status !== 400 || !body) return false;
  try {
    const parsed = JSON.parse(body) as { error?: unknown };
    if (typeof parsed?.error === "string") return parsed.error === "invalid_grant";
  } catch {
    // JSON değil — düz metinde ara
  }
  return body.includes("invalid_grant");
}

/** Otomatik yükleme günlüğü satırı (mağaza adıyla). */
export function reauthAutoUploadMessage(ebayUserId: string): string {
  return `${ebayUserId}: eBay bağlantısı koptu — Mağazalarım'dan yeniden bağla`;
}

/** Bekleyen ilanın lastEbayError metni. */
export function reauthListingError(): string {
  return "eBay bağlantısı koptu — Mağazalarım'dan mağazayı yeniden bağla; sonra ilan otomatik yayınlanır.";
}
