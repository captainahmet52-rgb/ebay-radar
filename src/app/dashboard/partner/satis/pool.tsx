"use client";

// Havuz: telefon/e-posta MASKELİ; "Numarayı al" ile numara sana geçer ve tam telefon açılır.
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEAD_MARKETS, MARKET_LABEL, MAX_OPEN_LEADS, type LeadMarket } from "@/lib/kaptan/sales-core";
import type { PoolView } from "@/lib/kaptan/sales";
import { CARD, GRADIENT_BTN } from "../_components/ui";
import { CHIP, errText, fmtDay, requestJson } from "../_components/client";

type Filter = "all" | LeadMarket;
const FILTERS: Filter[] = ["all", ...LEAD_MARKETS];

export function Pool({ openCount, refreshKey, onClaimed }: { openCount: number; refreshKey: number; onClaimed: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [pool, setPool] = useState<PoolView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const full = openCount >= MAX_OPEN_LEADS;

  const load = useCallback(async () => {
    try {
      setPool(await requestJson<PoolView>(`/api/partner/sales/pool?market=${filter}`));
      setErr(null);
    } catch (e) {
      setErr(errText(e, "Havuz yüklenemedi"));
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function claim(id: string) {
    setBusyId(id);
    setErr(null);
    try {
      await requestJson(`/api/partner/sales/leads/${id}`, "POST", { action: "claim" });
      onClaimed();
    } catch (e) {
      setErr(errText(e, "Numara alınamadı"));
      await load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-black uppercase tracking-wide text-slate-300">Havuz ({pool?.counts.all ?? "…"})</h2>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "text-xs font-semibold px-3 py-1 rounded-full border transition",
                filter === f ? "border-fuchsia-500/60 bg-fuchsia-500/15 text-white" : "border-slate-800 text-slate-400 hover:text-white"
              )}
            >
              {f === "all" ? "Hepsi" : MARKET_LABEL[f]}
              {pool ? ` ${pool.counts[f]}` : ""}
            </button>
          ))}
        </div>
      </div>
      {full && <p className="text-xs text-amber-300">Elinde {MAX_OPEN_LEADS} numara var — yenisini almak için önce birinin sonucunu bildir.</p>}
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!pool && !err && (
        <p className="text-sm text-slate-500 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Havuz yükleniyor…
        </p>
      )}
      {pool && pool.leads.length === 0 && (
        <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center">Havuzda numara yok. Biraz sonra tekrar bak.</p>
      )}
      {pool?.leads.map((l) => (
        <div key={l.id} className={cn(CARD, "flex flex-wrap items-center justify-between gap-3")}>
          <div className="min-w-0 space-y-1">
            <p className="font-bold break-words">{l.name || "İsimsiz"}</p>
            <p className="font-mono text-sm text-slate-400">{l.phoneMasked ?? "Telefon yok"}</p>
            <div className="flex flex-wrap gap-1.5">
              <span className={CHIP}>{MARKET_LABEL[l.market as LeadMarket] ?? l.market}</span>
              <span className={CHIP}>{l.sourceText}</span>
              <span className={CHIP}>{l.round}. tur</span>
              <span className={CHIP}>{fmtDay(l.createdAt)}</span>
            </div>
          </div>
          <button onClick={() => void claim(l.id)} disabled={full || busyId !== null} className={GRADIENT_BTN}>
            {busyId === l.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Numarayı al
          </button>
        </div>
      ))}
    </section>
  );
}
