"use client";

// Kaptan Paneli → Bugün: selamlama + durum, günlük rutin, günün raporu, hafta tablosu, yapılacaklar.
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { CapacityBanner } from "./_components/capacity-banner";
import { FleetPlanCard } from "./_components/fleet-plan-card";
import { MiniTasks } from "./_components/mini-tasks";
import { ReportForm } from "./_components/report-form";
import { TodayHero } from "./_components/today-hero";
import { TodayRoutine } from "./_components/today-routine";
import type { TodayStatus } from "./_components/today-types";
import { WeekTable } from "./_components/week-table";

const REFRESH_MS = 60_000;

export default function BugunPage() {
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [weekKey, setWeekKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/status?full=1", { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Durum alınamadı");
      setStatus(j);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Durum alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="space-y-8">
      {err && !status && <p className="text-sm text-rose-300">{err}</p>}
      {!status && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}
      {status && (
        <>
          <TodayHero status={status} />
          <CapacityBanner capacities={status.capacities} stuckAgents={status.stuckAgents} />
          <FleetPlanCard plan={status.fleetPlan} />
          <TodayRoutine capacities={status.capacities} sales={status.sales} />
        </>
      )}
      <ReportForm onSubmitted={() => setWeekKey((k) => k + 1)} />
      <WeekTable refreshKey={weekKey} />
      {status && <MiniTasks tasks={status.openTasks} total={status.tasks.open} />}
    </div>
  );
}
