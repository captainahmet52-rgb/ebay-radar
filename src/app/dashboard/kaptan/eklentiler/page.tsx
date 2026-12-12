"use client";

// Kaptan Paneli → Eklentiler: VDS'lerdeki tarama eklentileri. Üstte hedef halkası, altında Durum / Rehber.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { GuideView } from "./guide-view";
import { NewAgentModal } from "./new-agent-modal";
import { StatusView, sumRole } from "./status-view";
import { readJson, type AgentsData } from "./types";

const REFRESH_MS = 30_000;
const RING_R = 34;
const RING_LEN = 2 * Math.PI * RING_R;

interface ExtInfo {
  version: string | null;
  downloadable: boolean;
}

function Ring({ active, target, ok }: { active: number; target: number; ok: boolean }) {
  const ratio = target <= 0 ? 1 : Math.min(1, active / target);
  return (
    <div className="relative w-24 h-24 shrink-0">
      <svg viewBox="0 0 80 80" className="w-24 h-24 -rotate-90">
        <circle cx="40" cy="40" r={RING_R} fill="none" strokeWidth="8" className="stroke-slate-800" />
        <circle
          cx="40"
          cy="40"
          r={RING_R}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={RING_LEN}
          strokeDashoffset={RING_LEN * (1 - ratio)}
          className={cn("transition-all duration-700", ok ? "stroke-emerald-400" : "stroke-amber-400")}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <p className="text-lg font-black leading-none">
          {active}
          <span className="text-slate-500 text-sm font-bold">/{target}</span>
        </p>
      </div>
    </div>
  );
}

export default function EklentilerPage() {
  const [data, setData] = useState<AgentsData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<"durum" | "rehber">("durum");
  const [modal, setModal] = useState(false);
  const [ext, setExt] = useState<ExtInfo | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/kaptan/agents", { cache: "no-store" });
      const j = await readJson<AgentsData>(r);
      if (!r.ok) throw new Error(j.error || "Eklentiler alınamadı");
      setData(j);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Eklentiler alınamadı");
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    void fetch("/api/kaptan/agents/extension?info=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: ExtInfo | null) => setExt(j))
      .catch(() => setExt(null));
  }, []);

  const stock = data ? sumRole(data.capacity, "stock") : null;
  const ok = stock?.enough ?? true;
  const pending = data?.queues.filter((q) => q.status === "pending").reduce((s, q) => s + q.count, 0) ?? 0;
  const dlLabel = `Eklentiyi indir${ext?.version ? ` · v${ext.version}` : ""}`;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-600/20 via-slate-900 to-cyan-600/10 p-5 flex flex-wrap items-center gap-5 shadow-lg shadow-violet-500/5">
        {stock ? <Ring active={stock.active} target={stock.target} ok={ok} /> : <Loader2 className="w-6 h-6 animate-spin text-slate-500" />}
        <div className="flex-1 min-w-[220px]">
          <p className="text-xl font-black">{!stock ? "Yükleniyor…" : ok ? "Tam yol ileri 🚀" : "Eksik var"}</p>
          {stock && (
            <p className="text-sm text-slate-300 mt-1">
              {stock.active} eklenti çalışıyor · hedef {stock.target}
            </p>
          )}
          {pending > 0 && <p className="text-xs text-slate-500 mt-1">Radar kuyruğunda bekleyen iş: {pending.toLocaleString("tr-TR")}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setModal(true)}
            className="inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-violet-600 hover:brightness-110"
          >
            <Plus className="w-4 h-4" /> Yeni eklenti ekle
          </button>
          {ext?.downloadable ? (
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- zip indirme, sayfa geçişi değil
            <a
              href="/api/kaptan/agents/extension"
              download
              className="inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg border border-slate-600 hover:bg-slate-800"
            >
              <Download className="w-4 h-4" /> {dlLabel}
            </a>
          ) : (
            <button onClick={() => setView("rehber")} className="inline-flex items-center gap-1.5 text-sm font-bold px-4 py-2 rounded-lg border border-slate-600 hover:bg-slate-800">
              <Download className="w-4 h-4" /> Kurulum rehberi{ext?.version ? ` · v${ext.version}` : ""}
            </button>
          )}
        </div>
      </div>

      <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900/60 p-1">
        {(["durum", "rehber"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={cn("px-4 py-1.5 text-sm font-semibold rounded-md", view === v ? "bg-violet-600/40 text-white" : "text-slate-400 hover:text-white")}
          >
            {v === "durum" ? "Durum" : "Rehber"}
          </button>
        ))}
      </div>

      {err && <p className="text-sm text-rose-300">{err}</p>}
      {view === "rehber" ? (
        <GuideView />
      ) : data ? (
        <StatusView data={data} onChanged={() => void load()} />
      ) : (
        !err && (
          <p className="text-sm text-slate-400 inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Yükleniyor…
          </p>
        )
      )}

      {modal && (
        <NewAgentModal
          servers={data?.servers ?? []}
          onClose={() => setModal(false)}
          onCreated={() => void load()}
        />
      )}
      {data && data.servers.length === 0 && view === "durum" && (
        <p className="text-xs text-slate-500">
          İpucu: eklentileri sunucuya göre gruplamak için önce <Link href="/dashboard/kaptan/sunucular" className="text-cyan-300 underline">Sunucular</Link> sayfasına VDS&apos;lerini ekle.
        </p>
      )}
    </div>
  );
}
