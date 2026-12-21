// "Paketin açıldı" Telegram penceresi: saf karar mantığı (sunucu + istemci ortak, test edilebilir).
// "Satın aldı" = herhangi bir platformda süresi devam eden ÜCRETLİ paket. Deneme sayılmaz.

export const WELCOME_SUCCESS_MS = 2000;
/** Bağlama jetonu 15 dk yaşar; bitmeden bu kadar önce yenilenir. */
export const WELCOME_RENEW_MARGIN_MS = 60_000;
const WELCOME_RENEW_MIN_MS = 5_000;
export const WELCOME_DISMISS_STORAGE_KEY = "lean:telegram-welcome-dismissed";
/** Kendi alanları olan roller/sayfalar: kaptan, partner, tedarikçi, admin. */
const EXCLUDED_PATH_PREFIXES = ["/dashboard/kaptan", "/dashboard/partner", "/dashboard/tedarikci", "/admin"];
/** Bu roller müşteri penceresini hiç görmez (sunucu tarafı). */
export const WELCOME_EXCLUDED_ROLES = ["admin", "operator"];

export interface WelcomeInput {
  now: Date;
  userId: string;
  role: string | null | undefined;
  telegramChatId: string | null | undefined;
  botReady: boolean;
  /** eBay hesapları (deneme/ücretli fark etmez; hasEbay için de kullanılır). */
  ebay: { paidUntil: Date | null }[];
  amazon: { paidUntil: Date | null }[];
  shopify: { paidUntil: Date | null }[];
  etsy: { status: string; paymentStatus: string; planExpiresAt: Date | null }[];
}

export interface WelcomeStatus {
  /** Aktif ücretli paketin en geç bitişi (ISO) ya da yok. */
  paidUntil: string | null;
  /** Kapatma kaydının anahtarı: kullanıcı + en geç bitiş. Paket yenilenince değişir. */
  packageKey: string | null;
  hasEbay: boolean;
  linked: boolean;
  botReady: boolean;
}

export function evaluateWelcome(input: WelcomeInput): WelcomeStatus {
  const t = input.now.getTime();
  const active = (d: Date | null | undefined): d is Date => Boolean(d) && (d as Date).getTime() > t;

  const ends: Date[] = [
    ...input.ebay.map((s) => s.paidUntil).filter(active),
    ...input.amazon.map((s) => s.paidUntil).filter(active),
    ...input.shopify.map((s) => s.paidUntil).filter(active),
    ...input.etsy
      .filter((s) => s.status === "active" && s.paymentStatus === "paid")
      .map((s) => s.planExpiresAt)
      .filter(active),
  ];
  const excluded = WELCOME_EXCLUDED_ROLES.includes(input.role ?? "");
  const latest = excluded || ends.length === 0 ? null : ends.reduce((a, b) => (b.getTime() > a.getTime() ? b : a));
  const paidUntil = latest ? latest.toISOString() : null;
  return {
    paidUntil,
    packageKey: paidUntil ? `${input.userId}:${paidUntil}` : null,
    hasEbay: input.ebay.length > 0,
    linked: Boolean(input.telegramChatId),
    botReady: input.botReady,
  };
}

export function isWelcomePathAllowed(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return !EXCLUDED_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Pencere açılsın mı? Paket aktif + bağlı değil + bot hazır + bu paket için kapatılmamış. */
export function shouldShowWelcome(status: WelcomeStatus | undefined, dismissedKey: string | null): boolean {
  if (!status?.packageKey) return false;
  return !status.linked && status.botReady && dismissedKey !== status.packageKey;
}

/** Jeton bitmeden yeniden QR üretmek için bekleme (ms); asla 5 sn'den kısa değil (döngü koruması). */
export function msUntilRenewal(expiresAtMs: number, nowMs: number): number {
  return Math.max(WELCOME_RENEW_MIN_MS, expiresAtMs - WELCOME_RENEW_MARGIN_MS - nowMs);
}
