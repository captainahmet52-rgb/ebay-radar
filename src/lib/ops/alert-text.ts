// Sahibe giden HATA bildirimleri için metin temizliği: gizli anahtar / e-posta / sorgu dizesi sızmasın,
// mesaj kısa kalsın. (Bilinçli iş bildirimleri — ör. yeni satış — bunu kullanmaz.)
import { createHash } from "node:crypto";

export const ALERT_MAX_CHARS = 200;
export const ALERT_DEDUPE_MS = 30 * 60 * 1000;

export function sanitizeAlertText(input: unknown, max: number = ALERT_MAX_CHARS): string {
  const raw = input instanceof Error ? input.message : typeof input === "string" ? input : String(input ?? "");
  const cleaned = raw
    // Telegram bot anahtarı biçimi 123456:ABC...
    .replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[gizli]")
    // URL'de sorgu/parça kısmını at
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/gi, "$1")
    .replace(/\bBearer\s+\S+/gi, "Bearer [gizli]")
    .replace(/\b(token|key|secret|password|passwd|authorization|apikey|api_key|cookie)\s*[=:]\s*\S+/gi, "$1=[gizli]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-posta]")
    // Uzun rastgele görünen diziler (anahtar/jeton/özet)
    .replace(/[A-Za-z0-9_-]{24,}/g, "[gizli]")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

/** Aynı hatayı kimlik/sayı farkına rağmen aynı sayan kısa özet (susturma anahtarı için). */
export function alertHash(text: string): string {
  return createHash("sha1").update(text.replace(/\d+/g, "#")).digest("hex").slice(0, 10);
}
