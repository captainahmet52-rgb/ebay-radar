"use client";

// Partner → Satış: numara al, ara, sonucu bildir, alarm kur. Kaptan satış kütüphanesiyle aynı kurallar.
import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HistoryItem, MyLead } from "@/lib/kaptan/sales";
import { MAX_OPEN_LEADS, OUTCOME_LABEL, type Outcome } from "@/lib/kaptan/sales-core";
import { CARD, GHOST_BTN } from "../_components/ui";
import { errText, fmtDateTime, requestJson } from "../_components/client";
import { CoachReports } from "./coach-reports";
import { LeadCard } from "./lead-card";
import { Pool } from "./pool";
import { RulesCard } from "./rules-card";

interface SalesPayload {
  today: { calls: number; sales: number; appointments: number };
  mine: MyLead[];
  history: { items: HistoryItem[]; hasMore: boolean };
}

const REFRESH_MS = 60_000;
const HISTORY_SHOWN = 8;

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className={cn(CARD, "py-3")}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-2xl font-black mt-0.5">{value}</p>
    </div>
  );
}

function History({ items }: { items: HistoryItem[] }) {
  if (items.length === 0) return null;
  return (
    <section className={cn(CARD, "space-y-2")}>
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Son görüşmelerim</h2>
      {items.slice(0, HISTORY_SHOWN).map((h) => (
        <p key={h.id} className="text-xs text-slate-400">
          {fmtDateTime(h.createdAt)} · <b className="text-slate-200">{h.leadName || "İsimsiz"}</b> · {OUTCOME_LABEL[h.outcome as Outcome] ?? h.outcome}
          {h.note ? ` — ${h.note}` : ""}
        </p>
      ))}
    </section>
  );
}

export default function PartnerSalesPage() {
  const [data, setData] = useState<SalesPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [poolKey, setPoolKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await requestJson<SalesPayload>("/api/partner/sales"));
      setErr(null);
    } catch (e) {
      setErr(errText(e, "Yüklenemedi"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const changed = useCallback(() => {
    setPoolKey((k) => k + 1);
    void load();
  }, [load]);

  if (!data && !err) {
    return (
      <p className="text-sm text-slate-400 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
      </p>
    );
  }
  if (!data) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-rose-300">{err}</p>
        <button onClick={() => void load()} className={GHOST_BTN}>
          <RefreshCw className="w-4 h-4" /> Tekrar dene
        </button>
      </div>
    );
  }

  return (
    <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
      <div className="space-y-6 min-w-0">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Tile label="Bugün görüşme" value={data.today.calls} />
          <Tile label="Randevu" value={data.today.appointments} />
          <Tile label="Satış" value={data.today.sales} />
          <Tile label="Açık numara" value={`${data.mine.length}/${MAX_OPEN_LEADS}`} />
        </div>
        {err && <p className="text-sm text-rose-300">{err}</p>}

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Elimdekiler ({data.mine.length})</h2>
            <button onClick={() => void load()} disabled={loading} className={GHOST_BTN} aria-label="Yenile">
              <RefreshCw className={cn("w-3.5 h-3.5", loading && "animate-spin")} /> Yenile
            </button>
          </div>
          {data.mine.length === 0 ? (
            <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center">
              Elinde numara yok. Aşağıdaki havuzdan bir numara al.
            </p>
          ) : (
            data.mine.map((l) => <LeadCard key={l.id} lead={l} onChanged={changed} />)
          )}
        </section>

        <Pool refreshKey={poolKey} openCount={data.mine.length} onClaimed={changed} />
        <History items={data.history.items} />
      </div>

      <div className="space-y-4 lg:sticky lg:top-4">
        <RulesCard />
        <CoachReports />
      </div>
    </div>
  );
}
