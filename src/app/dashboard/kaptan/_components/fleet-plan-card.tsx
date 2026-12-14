"use client";

// Bugün → Filo planı: açıklama kutusu + rol başına kart (rozet, doluluk çubuğu, düz Türkçe açıklama).
// Tüm rakam ve cümleler sunucuda hesaplanır (lib/kaptan/fleet-plan*.ts); burası yalnız gösterir.
import { AlertTriangle, ShieldCheck, Ship } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARD } from "./ui";
import type { TodayFleetPlan, TodayFleetRow } from "./today-types";

/** "**kalın**" işaretli metni kalın parçalara böler. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split("**").map((part, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-bold text-white">
            {part}
          </strong>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

function RoleCard({ r }: { r: TodayFleetRow }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="text-sm font-bold text-white">{r.label}</h3>
        <span
          className={cn(
            "rounded-full px-3 py-0.5 text-xs font-bold whitespace-nowrap",
            r.pillOk ? "bg-emerald-400 text-emerald-950" : "bg-amber-400 text-amber-950"
          )}
        >
          {r.pill}
        </span>
      </div>
      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(r.progress * 100)}
        aria-label={`${r.label}: ${r.pill}`}
      >
        <div className={cn("h-full rounded-full", r.pillOk ? "bg-emerald-400" : "bg-amber-400")} style={{ width: `${Math.round(r.progress * 100)}%` }} />
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-300">{r.description}</p>
    </div>
  );
}

export function FleetPlanCard({ plan }: { plan: TodayFleetPlan | null | undefined }) {
  if (!plan) return null;
  const Icon = plan.safe ? ShieldCheck : AlertTriangle;
  return (
    <section className={cn(CARD, "space-y-3")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Ship className="w-5 h-5 shrink-0 text-violet-300" />
        <h2 className="text-base font-bold text-white">Filo planı</h2>
        <p className="w-full sm:w-auto sm:flex-1 text-xs text-slate-400">{plan.summary}</p>
      </div>
      <div
        className={cn(
          "rounded-xl border px-4 py-3 flex items-center gap-3",
          plan.safe ? "border-emerald-500/30 bg-emerald-500/10" : "border-amber-500/40 bg-amber-500/10"
        )}
      >
        <Icon className={cn("w-5 h-5 shrink-0", plan.safe ? "text-emerald-300" : "text-amber-300")} />
        <p className={cn("text-sm font-bold", plan.safe ? "text-emerald-200" : "text-amber-200")}>{plan.headline}</p>
      </div>
      <p className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3 text-sm leading-relaxed text-slate-200">
        <RichText text={plan.intro} />
      </p>
      <div className="space-y-2">
        {plan.rows.map((r) => (
          <RoleCard key={r.role} r={r} />
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        Her kelime ~{plan.productsPerKeyword.toLocaleString("tr-TR")} ürün sayfası işi çıkarıyor ({plan.productsPerKeywordMeasured ? "son 7 günden ölçüldü" : "tahmin — henüz yeterli veri yok"}).
      </p>
    </section>
  );
}
