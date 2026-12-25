// Eklenti anahtarı — saf yardımcılar (veritabanı yok, test edilebilir).
// Anahtar satıcıya BİR KEZ gösterilir; sunucuda yalnız SHA-256 özeti tutulur.

import { createHash, randomBytes } from "node:crypto";

export const EXTENSION_KEY_PREFIX = "lak_";
const KEY_BODY_BYTES = 24; // base64url → 32 karakter
const KEY_PATTERN = /^lak_[A-Za-z0-9_-]{32}$/;
const HINT_LENGTH = 4;

export function generateExtensionKey(): string {
  return EXTENSION_KEY_PREFIX + randomBytes(KEY_BODY_BYTES).toString("base64url");
}

export function isWellFormedKey(key: string | null | undefined): key is string {
  return typeof key === "string" && KEY_PATTERN.test(key);
}

export function hashExtensionKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** Panelde hangi anahtarın kullanıldığını tanımak için son 4 karakter. */
export function extensionKeyHint(key: string): string {
  return key.slice(-HINT_LENGTH);
}

/** "Authorization: Bearer lak_…" başlığından anahtarı alır; biçimi bozuksa null. */
export function bearerKey(headers: Headers): string | null {
  const raw = headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(raw.trim());
  const key = match?.[1] ?? null;
  return isWellFormedKey(key) ? key : null;
}

/** Sürüm en yeniden eski mi ("3.1.2" < "3.2.1"). Sürüm bildirmeyen eklenti eski sayılır. */
export function isOlderVersion(version: string | null, latest: string): boolean {
  const a = (version ?? "").split(".").map((n) => Number(n) || 0);
  const b = latest.split(".").map(Number);
  const i = b.findIndex((n, k) => n !== (a[k] ?? 0));
  return i >= 0 && (a[i] ?? 0) < b[i];
}
