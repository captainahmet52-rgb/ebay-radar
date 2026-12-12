"use client";

// Kaptan → Satış Havuzu: numarayı üstlen, hemen ara, sonucu bildir.
import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { AddLead } from "./add-lead";
import { AdminClaimed } from "./admin-claimed";
import { History } from "./history";
import { MyLeads } from "./my-leads";
import { Pool, type MarketFilter } from "./pool";
import { BTN_GHOST, CARD, type SalesPayload } from "./shared";

type Tab = "active" | "history";
const REFRESH_MS = 60_000;

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className={cn(CARD, "px-4 py-3")}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-2xl font-black mt-0.5">{value}</p>
    </div>
  );
}

export default function SatisPage() {
  const [tab, setTab] = useState<Tab>("active");
  const [filter, setFilter] = useState<MarketFilter>("all");
  const [data, setData] = useState<SalesPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/kaptan/sales?market=${filter}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return setErr(j.error || "Yüklenemedi");
      setErr(null);
      setData(j);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">Satış Havuzu</h1>
          <p className="text-sm text-slate-400">Numarayı üstlen, hemen ara, sonucu bildir.</p>
        </div>
        <div className="flex gap-2">
          <AddLead onAdded={() => void load()} />
          <button onClick={() => void load()} disabled={loading} className={BTN_GHOST}>
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} /> Yenile
          </button>
        </div>
      </div>

      <div className="flex gap-1 border-b border-slate-800">
        {([["active", "Aktif"], ["history", "Geçmişim"]] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors",
              tab === key ? "border-violet-400 text-white" : "border-transparent text-slate-400 hover:text-white"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {err && <p className="text-sm text-rose-300 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2">{err}</p>}

      {tab === "history" ? (
        <History />
      ) : !data ? (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      ) : (
        <>
          <div className="grid gap-3 grid-cols-3">
            <Tile label="Bugünkü görüşme" value={data.today.calls} />
            <Tile label="Bugünkü satış" value={data.today.sales} />
            <Tile label="Bugünkü randevu" value={data.today.appointments} />
          </div>
          <MyLeads leads={data.mine} onChanged={() => void load()} />
          <Pool pool={data.pool} filter={filter} onFilter={setFilter} onChanged={() => void load()} />
          {data.adminClaimed && <AdminClaimed leads={data.adminClaimed} onChanged={() => void load()} />}
        </>
      )}
    </div>
  );
}
