// Rotasyon planı — SAF fonksiyonlar. Ölü ilanı kapatıp yeniye yer açar, ama mağazayı
// ASLA çıplak bırakmaz (aktif ilan sayısı alt sınırın altına inmez).

export const ROTATION_PER_DAY_CHOICES = [0, 1, 2, 3, 5, 10] as const;
export const ROTATION_MIN_AGE_CHOICES = [7, 10, 15, 21, 30, 45, 60, 90] as const;
export const ROTATION_MIN_AGE_MIN = 7;
export const ROTATION_MIN_AGE_MAX = 365;
/** Satış limiti biliniyorsa: aktif ilan sayısı, limitin yettiği ilan sayısının bu oranının altına inmez. */
export const ROTATION_FLOOR_RATIO = 0.5;
/** Satış limiti bilinmiyorsa: aktif ilan sayısı bunun altına inmez. */
export const ROTATION_FLOOR_UNKNOWN_LIMIT = 100;

/** `limitListings`: eBay limitinin (adet/tutar) kaç İLANA yettiği — ham adet limiti değil (bkz. limitInListings). */
export function rotationFloor(limitListings: number | null): number {
  if (limitListings !== null && limitListings > 0) {
    return Math.ceil(limitListings * ROTATION_FLOOR_RATIO);
  }
  return ROTATION_FLOOR_UNKNOWN_LIMIT;
}

/** Bugün kaç ilan kapatılabilir: min(günlük hedef, adaylar, tabanın üstündeki fazlalık). */
export function planRotationCount(args: {
  rotationPerDay: number;
  activeCount: number;
  limitListings: number | null;
  candidateCount: number;
}): number {
  if (args.rotationPerDay <= 0) return 0;
  const spare = Math.max(0, args.activeCount - rotationFloor(args.limitListings));
  return Math.max(0, Math.min(args.rotationPerDay, args.candidateCount, spare));
}

export interface RotationCandidate {
  id: string;
  createdAt: Date;
}

/** En eski önce; eşitlikte id (deterministik). Girdiyi DEĞİŞTİRMEZ. */
export function sortOldestFirst<T extends RotationCandidate>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const d = a.createdAt.getTime() - b.createdAt.getTime();
    return d !== 0 ? d : a.id.localeCompare(b.id);
  });
}

/**
 * Sınırlı bellekte "en eski K aday" tutar (100K ilanda tüm adayları RAM'e yığmamak için).
 * Yeni dizi döner.
 */
export function keepOldest<T extends RotationCandidate>(current: readonly T[], incoming: readonly T[], k: number): T[] {
  return sortOldestFirst([...current, ...incoming]).slice(0, Math.max(0, k));
}

export function describeRotationResult(args: { ended: number; wanted: number; reason?: string }): string {
  if (args.reason) return args.reason;
  if (args.wanted === 0) return "Rotasyon kapalı.";
  return `${args.ended} ilan kapatıldı (hedef ${args.wanted}).`;
}
