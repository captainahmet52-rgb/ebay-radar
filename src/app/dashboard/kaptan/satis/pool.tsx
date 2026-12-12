"use client";

// HAVUZ: maskeli numaralar, pazar filtresi, "Bu Numarayı Al".
import { useState } from "react";
import { Loader2, Mail, Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { MARKET_LABEL, type LeadMarket } from "@/lib/kaptan/sales-core";
import { BTN_PRIMARY, CARD, CHIP, fmtDate, postJson, type PoolView } from "./shared";

export type MarketFilter = "all" | LeadMarket;
const FILTERS: { key: MarketFilter; label: string }[] = [
  { key: "all", label: "Tümü" },
  ...(["etsy", "ebay", "amazon", "shopify", "general"] as const).map((m) => ({ key: m as MarketFilter, label: MARKET_LABEL[m] })),
];

export function Pool({
  pool,
  filter,
  onFilter,
  onChanged,
}: {
  pool: PoolView;
  filter: MarketFilter;
  onFilter: (f: MarketFilter) => void;
  onChanged: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function claim(id: string) {
    setBusyId(id);
    setErr(null);
    try {
      await postJson(`/api/kaptan/sales/leads/${id}`, { action: "claim" });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Üstlenilemedi");
    } finally {
      setBusyId(null);
      onChanged();
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Havuz ({pool.counts.all})</h2>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => onFilter(f.key)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm font-semibold transition-colors",
              filter === f.key ? "border-violet-400 bg-violet-600/30 text-white" : "border-slate-700 bg-slate-900/60 text-slate-300 hover:bg-slate-800"
            )}
          >
            {f.label} <span className="text-slate-400">{pool.counts[f.key]}</span>
          </button>
        ))}
      </div>
      {err && <p className="text-sm text-rose-300 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2">{err}</p>}
      {pool.leads.length === 0 ? (
        <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center">Havuzda numara yok.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {pool.leads.map((l) => (
            <div key={l.id} className={cn(CARD, "p-4 space-y-2")}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 shrink-0 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 grid place-items-center font-black">
                    {(l.name ?? l.emailMasked ?? "?").charAt(0).toUpperCase()}
                  </div>
                  <p className="font-bold truncate">{l.name || "İsimsiz"}</p>
                </div>
                <span className={CHIP}>{MARKET_LABEL[l.market as LeadMarket] ?? l.market}</span>
              </div>
              <div className="text-sm text-slate-300 space-y-0.5">
                {l.phoneMasked && (
                  <p className="inline-flex items-center gap-2 font-mono">
                    <Phone className="w-3.5 h-3.5 text-slate-500" /> {l.phoneMasked}
                  </p>
                )}
                {l.emailMasked && (
                  <p className="flex items-center gap-2 font-mono">
                    <Mail className="w-3.5 h-3.5 text-slate-500" /> {l.emailMasked}
                  </p>
                )}
              </div>
              <p className="text-xs text-slate-400">
                {l.sourceText} · {fmtDate(l.createdAt)}
                {l.round > 1 ? ` · ${l.round}. tur` : ""}
              </p>
              <button onClick={() => void claim(l.id)} disabled={busyId !== null} className={cn(BTN_PRIMARY, "w-full")}>
                {busyId === l.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Bu Numarayı Al
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
