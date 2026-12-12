"use client";

// Bugün → "Bu hafta": Pzt-Paz rapor tablosu, Bu hafta / Geçen hafta, 4 özet kutusu.
import { useEffect, useState } from "react";
import { Check, Loader2, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WeekView } from "@/lib/kaptan/report";
import { CARD } from "./ui";

type Which = "this" | "last";

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className={cn(CARD, "!py-3")}>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-lg font-black mt-0.5">{value}</p>
    </div>
  );
}

export function WeekTable({ refreshKey }: { refreshKey: number }) {
  const [which, setWhich] = useState<Which>("this");
  const [week, setWeek] = useState<WeekView | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = await fetch(`/api/kaptan/report?week=${which}`, { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Hafta alınamadı");
        if (alive) {
          setWeek(j.week);
          setErr(null);
        }
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : "Hafta alınamadı");
      }
    })();
    return () => {
      alive = false;
    };
  }, [which, refreshKey]);

  const t = week?.totals;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-black">Bu hafta</h3>
        <div className="inline-flex rounded-lg border border-slate-700 overflow-hidden" role="group" aria-label="Hafta seç">
          {(["this", "last"] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={which === w}
              onClick={() => {
                setWeek(null);
                setWhich(w);
              }}
              className={cn("px-3 py-1.5 text-xs font-semibold", which === w ? "bg-gradient-to-r from-cyan-600 to-violet-600 text-white" : "text-slate-300 hover:bg-slate-800")}
            >
              {w === "this" ? "Bu hafta" : "Geçen hafta"}
            </button>
          ))}
        </div>
      </div>

      {err && <p className="text-sm text-rose-300">{err}</p>}
      {!week && !err && (
        <p className="text-sm text-slate-400 inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
        </p>
      )}

      {week && t && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Tile label="Rapor yazılan gün" value={`${t.daysWritten}/7`} />
            <Tile label="Konuşulan kişi" value={String(t.callsTalked)} />
            <Tile label="Satış" value={week.salesTarget != null ? `${t.salesCount}/${week.salesTarget}` : String(t.salesCount)} />
            <Tile label="WhatsApp günü" value={`${t.whatsappDays}`} />
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/40">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-400 border-b border-slate-800">
                  <th className="px-3 py-2 font-semibold">Gün</th>
                  <th className="px-3 py-2 font-semibold">Rapor</th>
                  <th className="px-3 py-2 font-semibold">Konuşulan</th>
                  <th className="px-3 py-2 font-semibold">Satış</th>
                  <th className="px-3 py-2 font-semibold">WhatsApp cevap</th>
                  <th className="px-3 py-2 font-semibold">Not</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {week.rows.map((r) => (
                  <tr key={r.day} className={cn(r.isFuture && "opacity-40")}>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {r.weekday} <span className="text-xs text-slate-500">{r.day.slice(5).split("-").reverse().join(".")}</span>
                    </td>
                    <td className="px-3 py-2">
                      {r.written ? <Check className="w-4 h-4 text-emerald-300" aria-label="yazıldı" /> : <Minus className="w-4 h-4 text-slate-600" aria-label="yazılmadı" />}
                    </td>
                    <td className="px-3 py-2">{r.isFuture ? "—" : r.callsTalked}</td>
                    <td className="px-3 py-2">{r.isFuture ? "—" : r.salesCount}</td>
                    <td className="px-3 py-2">{r.isFuture ? "—" : r.whatsappReplied}</td>
                    <td className="px-3 py-2 text-xs text-slate-400 max-w-[260px] truncate">{r.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
