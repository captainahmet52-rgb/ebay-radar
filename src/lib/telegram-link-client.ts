// İstemci ortak parçaları: Telegram bağlama bağlantısı iste + QR üret (TelegramConnect ve karşılama penceresi).

export type TelegramLinkResult = { ok: true; url: string; expiresAt: number | null } | { ok: false; error: string };

export async function requestTelegramLink(bot: "customer" | "ops"): Promise<TelegramLinkResult> {
  const res = await fetch("/api/settings/telegram/link", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bot }),
  });
  const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string; expiresAt?: string };
  if (!res.ok || !j.url) return { ok: false, error: j.error ?? "Bağlantı hazırlanamadı, biraz sonra tekrar dene" };
  const exp = j.expiresAt ? Date.parse(j.expiresAt) : NaN;
  return { ok: true, url: j.url, expiresAt: Number.isFinite(exp) ? exp : null };
}

/** Koyu karakter beyaz zemin: koyu temada da okunur. margin = sessiz bölge (modül). */
export async function makeTelegramQr(url: string, width: number, margin = 1): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(url, { margin, width, color: { dark: "#0f172a", light: "#ffffff" } });
}
