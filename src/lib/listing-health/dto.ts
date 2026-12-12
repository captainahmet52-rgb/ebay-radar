// /api/health ve sayfa arasında paylaşılan şekiller + saf yardımcılar.

import { RATE_THRESHOLDS, TRACKING_MIN_PCT, CAREFUL_RATIO } from "@/lib/listing-health/shield";

export interface MetricBar {
  key: string;
  label: string;
  value: number | null;
  limit: number;
  /** "lower": düşük iyi (hata oranı); "higher": yüksek iyi (takip yükleme). */
  direction: "lower" | "higher";
  official: boolean;
  status: "good" | "warn" | "bad" | "unknown";
}

export type MetricsJson = {
  defectRatePct?: number | null;
  casesRatePct?: number | null;
  lateShipmentRatePct?: number | null;
  trackingRatePct?: number | null;
} | null;

function lowerStatus(value: number | null, limit: number): MetricBar["status"] {
  if (value === null) return "unknown";
  if (value > limit) return "bad";
  if (value >= limit * CAREFUL_RATIO && value > 0) return "warn";
  return "good";
}

/** Sayfadaki metrik çubukları: değer, eBay/Kalkan sınırı ve renk durumu. */
export function buildMetricBars(metrics: MetricsJson): MetricBar[] {
  const m = metrics ?? {};
  const values: Record<string, number | null> = {
    defect: m.defectRatePct ?? null,
    cases: m.casesRatePct ?? null,
    late: m.lateShipmentRatePct ?? null,
  };
  const bars: MetricBar[] = RATE_THRESHOLDS.map((t) => ({
    key: t.key,
    label: t.label,
    value: values[t.key],
    limit: t.limitPct,
    direction: "lower",
    official: t.official,
    status: lowerStatus(values[t.key], t.limitPct),
  }));
  const tracking = m.trackingRatePct ?? null;
  bars.push({
    key: "tracking",
    label: "Takip no. zamanında yüklendi",
    value: tracking,
    limit: TRACKING_MIN_PCT,
    direction: "higher",
    official: false,
    status: tracking === null ? "unknown" : tracking < TRACKING_MIN_PCT ? "warn" : "good",
  });
  return bars;
}

export const SHIELD_EFFECT: Record<string, string> = {
  normal: "Yükleme normal hızda sürüyor.",
  careful: "Yükleme yarıya iner.",
  paused: "Yükleme durur (yeni ilan çıkmaz).",
};
