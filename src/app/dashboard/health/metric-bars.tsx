"use client";

import type { MetricBarDto } from "./types";

const BAR_COLOR: Record<MetricBarDto["status"], string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-500",
  unknown: "bg-slate-600",
};

const STATUS_TEXT: Record<MetricBarDto["status"], string> = {
  good: "Güvenli",
  warn: "Dikkat",
  bad: "Sınır aşıldı",
  unknown: "Veri yok",
};

function pct(n: number): string {
  return `%${(Math.round(n * 100) / 100).toString().replace(".", ",")}`;
}

/** "lower": çubuk dolulukla sınıra yaklaşmayı gösterir. "higher": hedefin altı kötüdür. */
function fillPercent(m: MetricBarDto): number {
  if (m.value === null) return 0;
  if (m.direction === "higher") return Math.min(100, Math.max(2, m.value));
  return Math.min(100, Math.max(m.value > 0 ? 3 : 0, (m.value / m.limit) * 100));
}

export function MetricBars({ metrics }: { metrics: MetricBarDto[] }) {
  return (
    <div className="space-y-4">
      {metrics.map((m) => (
        <div key={m.key}>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-slate-200 min-w-0">{m.label}</span>
            <span className="text-xs text-slate-400">
              <span className="font-mono text-white">{m.value === null ? "—" : pct(m.value)}</span>
              {" · "}
              {m.direction === "lower" ? "sınır" : "hedef ≥"} {pct(m.limit)}
              {!m.official && <span className="text-slate-500"> (Kalkan sınırı)</span>}
            </span>
          </div>
          <div className="mt-1.5 h-2.5 rounded-full bg-slate-800 overflow-hidden relative">
            <div
              className={`h-full rounded-full transition-all ${BAR_COLOR[m.status]}`}
              style={{ width: `${fillPercent(m)}%` }}
            />
            {m.direction === "lower" && <div className="absolute inset-y-0 right-0 w-px bg-slate-500/60" />}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">{STATUS_TEXT[m.status]}</p>
        </div>
      ))}
    </div>
  );
}
