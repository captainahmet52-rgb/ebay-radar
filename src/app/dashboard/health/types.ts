export interface HealthAccountOption {
  id: string;
  ebayUserId: string;
  marketplace: string;
  isActive: boolean;
  oauthScopeVersion: number;
  sellerLevel: string | null;
  shieldMode: string;
}

export interface MetricBarDto {
  key: string;
  label: string;
  value: number | null;
  limit: number;
  direction: "lower" | "higher";
  official: boolean;
  status: "good" | "warn" | "bad" | "unknown";
}

export interface HealthDetail {
  account: { id: string; ebayUserId: string; marketplace: string; isActive: boolean };
  needsReconnect: boolean;
  sellerLevel: string | null;
  healthCheckedAt: string | null;
  shield: { mode: "normal" | "careful" | "paused"; reason: string | null; effect: string };
  metrics: MetricBarDto[];
  doctor: { windowDays: number; treated: number; recovered: number; rotated: number };
  rotation: {
    perDay: number;
    minAgeDays: number;
    lastRunAt: string | null;
    lastResult: string | null;
    activeCount: number;
    /** Rotasyon aktif ilan sayısını bunun altına indirmez. */
    floor: number;
    limitKnown: boolean;
  };
}

export interface RotationHistoryRow {
  id: string;
  at: string;
  detail: string | null;
  impressions30d: number | null;
  asin: string | null;
  title: string | null;
}

export const LEVEL_LABEL: Record<string, { text: string; cls: string }> = {
  TOP_RATED: { text: "Top Rated", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  ABOVE_STANDARD: { text: "Above Standard", cls: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  BELOW_STANDARD: { text: "Below Standard", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
};

export const SHIELD_LABEL: Record<string, { text: string; cls: string }> = {
  normal: { text: "Normal", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  careful: { text: "Dikkatli", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  paused: { text: "Durduruldu", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
};

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
}
