// Partner Satış paneli kuralları — SAF. Kaptan akışı (sales.ts / sales-core.ts) aynen kullanılır;
// partnerde ek olarak anlamlı sonuçlarda en az 30 karakterlik not istenir (koç raporu bu notlardan beslenir).

import type { Outcome } from "@/lib/kaptan/sales-core";

export const PARTNER_NOTE_MIN = 30;
/** Notu zorunlu olmayan sonuçlar: açmadı / yanlış numara (konuşma olmadı). */
const NOTE_OPTIONAL: readonly Outcome[] = ["no_answer", "wrong_number"];

export function noteRequired(outcome: Outcome): boolean {
  return !NOTE_OPTIONAL.includes(outcome);
}

/** Not kuralı ihlali varsa Türkçe hata, yoksa null. */
export function noteError(outcome: Outcome, note: string | undefined): string | null {
  if (!noteRequired(outcome)) return null;
  const len = (note ?? "").trim().length;
  if (len >= PARTNER_NOTE_MIN) return null;
  return `Görüşmeyi en az ${PARTNER_NOTE_MIN} karakterle anlat (şu an ${len}) — ne konuştunuz, sıradaki adım ne?`;
}
