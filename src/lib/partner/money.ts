// Para yardımcıları: Prisma Decimal -> number, hep kuruşa (cent) yuvarlı.

export function num(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Komisyon = ödeme × oran, kuruşa yuvarlı (tam sayı kuruş üzerinden, kayan nokta hatası yok). */
export function computeCommissionUsd(paymentUsd: number, ratePct: number): number {
  if (!(paymentUsd > 0) || !(ratePct > 0)) return 0;
  const cents = Math.round(paymentUsd * 100);
  return Math.round((cents * ratePct) / 100) / 100;
}

const ISTANBUL_OFFSET_MS = 3 * 3600_000; // UTC+3, yaz saati yok

/** İçinde bulunulan İstanbul ayının başlangıcı (UTC Date). */
export function istanbulMonthStart(now: Date): Date {
  const shifted = new Date(now.getTime() + ISTANBUL_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - ISTANBUL_OFFSET_MS);
}
