// eBay aylık satış tutarı limiti dolunca (errorId 25002) mağazaya yeni yükleme/yayınlama durur.
// Hesap Kalkanı'ndan (shieldMode) bağımsız: o her gün yeniden hesaplanıp ezilir.

/** Hata metni "bu ay listeleyebileceğin tutarı aştın" (25002) mu? */
export function isEbayAmountLimitError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return /"errorId"\s*:\s*25002/.test(raw) && /exceed the amount you can list/i.test(raw);
}

/** Bir sonraki takvim ayının 1'i 00:00 UTC. */
// shortcut: eBay aylık limiti takvim ayına göre sıfırlanır varsayımı; hesap bazlı sıfırlama tarihi okunursa ona geç
export function nextMonthStartUtc(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export function isLimitPaused(until: Date | null | undefined, now: Date = new Date()): boolean {
  return !!until && until.getTime() > now.getTime();
}

export function formatPauseDate(until: Date): string {
  return until.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export function limitPauseReason(until: Date): string {
  return `eBay aylık satış tutarı limiti doldu, ${formatPauseDate(until)} tarihinde devam eder`;
}
