"use client";

// Geçmişim: benim görüşme kayıtlarım, sayfa başı 50.
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { MARKET_LABEL, OUTCOME_LABEL, type LeadMarket, type Outcome } from "@/lib/kaptan/sales-core";
import { BTN_GHOST, CARD, CHIP, fmtDateTime } from "./shared";
import type { HistoryItem } from "@/lib/kaptan/sales";

export function History() {
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (p: number) => {
    setErr(null);
    const r = await fetch(`/api/kaptan/sales/history?page=${p}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErr(j.error || "Geçmiş yüklenemedi");
    setItems(j.items);
    setHasMore(Boolean(j.hasMore));
  }, []);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  if (err) return <p className="text-sm text-rose-300">{err}</p>;
  if (!items)
    return (
      <p className="text-sm text-slate-400 inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
      </p>
    );

  return (
    <section className="space-y-3">
      {items.length === 0 ? (
        <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-800 px-4 py-6 text-center">Henüz görüşme kaydın yok.</p>
      ) : (
        <div className={cn(CARD, "divide-y divide-slate-800")}>
          {items.map((i) => (
            <div key={i.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-bold">{i.leadName || "İsimsiz"}</span>
              <span className={CHIP}>{OUTCOME_LABEL[i.outcome as Outcome] ?? i.outcome}</span>
              {i.market && <span className={CHIP}>{MARKET_LABEL[i.market as LeadMarket] ?? i.market}</span>}
              <span className="text-xs text-slate-500">{fmtDateTime(i.createdAt)}</span>
              {i.note && <p className="w-full text-xs text-slate-400">{i.note}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} className={BTN_GHOST}>
          Yeni olanlar
        </button>
        <button onClick={() => setPage((p) => p + 1)} disabled={!hasMore} className={BTN_GHOST}>
          Eski olanlar
        </button>
      </div>
    </section>
  );
}
