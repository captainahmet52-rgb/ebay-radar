"use client";

import {
  createContext, useContext, useState, useEffect, useCallback, type ReactNode,
} from "react";
import { AlertCircle, Loader2, RefreshCw } from "lucide-react";
import type { EtsyOverview } from "@/types/etsyflow";

// Etsy'nin kendi marka turuncusu — panel rengi bağlı olduğu platforma göre belirlenir
export const ETSY_ACCENT = "#f1641e";
export const ETSY_ACCENT2 = "#d65212";

// ─── Veri katmanı (tek fetch, tüm sayfalar paylaşır) ────────────────────────

export type EtsyState =
  | { kind: "loading" }
  | { kind: "not-configured" }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: EtsyOverview };

interface EtsyCtxValue {
  state: EtsyState;
  reload: () => void;
  email: string | null;
}

const EtsyCtx = createContext<EtsyCtxValue | null>(null);

export function useEtsyData(): EtsyCtxValue {
  const ctx = useContext(EtsyCtx);
  if (!ctx) throw new Error("useEtsyData must be used within EtsyDataProvider");
  return ctx;
}

export function EtsyDataProvider({ email, children }: { email: string | null; children: ReactNode }) {
  const [state, setState] = useState<EtsyState>({ kind: "loading" });

  const reload = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/etsy/overview");
      if (res.status === 503) return setState({ kind: "not-configured" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        return setState({ kind: "error", message: j.error ?? `Hata (${res.status})` });
      }
      const data: EtsyOverview = await res.json();
      setState({ kind: "ready", data });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : "Bağlantı hatası" });
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return <EtsyCtx.Provider value={{ state, reload, email }}>{children}</EtsyCtx.Provider>;
}

/** Veri hazır olana kadar durum ekranlarını gösterir; hazırsa render prop'u çağırır. */
export function EtsyReady({ children }: { children: (data: EtsyOverview) => ReactNode }) {
  const { state } = useEtsyData();

  if (state.kind === "loading") {
    return (
      <div className="flex items-center gap-3 text-stone-400 py-24 justify-center">
        <Loader2 className="h-6 w-6 animate-spin" /> Yükleniyor...
      </div>
    );
  }
  if (state.kind === "not-configured") {
    return (
      <div><InfoCard
        title="Etsy bağlantısı kurulmadı"
        text="Etsy servisi şu anda kullanılamıyor. Lütfen kısa süre sonra tekrar dene."
      /></div>
    );
  }
  if (state.kind === "error") {
    return <div className="py-8"><InfoCard title="Etsy verileri alınamadı" text={state.message} /></div>;
  }
  return <>{children(state.data)}</>;
}

// ─── Ortak UI ───────────────────────────────────────────────────────────────

export function PageHeader({ title, subtitle, onRefresh }: { title: string; subtitle?: string; onRefresh?: () => void }) {
  const { reload } = useEtsyData();
  return (
    <div className="mb-6 flex items-start justify-between gap-4 sm:mb-8">
      <div className="min-w-0">
        <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-orange-400">Lean Automation / Etsy</p>
        <h1 className="break-words text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-400">{subtitle}</p>}
      </div>
      <button
        onClick={onRefresh ?? reload}
        className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-stone-300 transition-colors hover:border-orange-400/40 hover:text-white focus-visible:outline-2 focus-visible:outline-orange-400"
      >
        <RefreshCw className="h-4 w-4" /> Yenile
      </button>
    </div>
  );
}

export function Stat({
  icon: Icon, label, value, sub,
}: { icon: React.ElementType; label: string; value: number; sub?: string }) {
  return (
    <div
      className="relative rounded-2xl p-4 sm:p-5 overflow-hidden"
      style={{
        background: "linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.015) 100%)",
        border: "1px solid rgba(255,255,255,0.07)",
      }}
    >
      <div
        className="absolute -top-8 -right-8 w-24 h-24 pointer-events-none"
        style={{ background: `radial-gradient(circle, ${ETSY_ACCENT}26 0%, transparent 70%)`, filter: "blur(20px)" }}
      />
      <div className="relative">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center mb-3 sm:mb-4"
          style={{ background: `${ETSY_ACCENT}1f`, border: `1px solid ${ETSY_ACCENT}33` }}
        >
          <Icon className="h-5 w-5" style={{ color: ETSY_ACCENT }} />
        </div>
        <p className="text-3xl font-black leading-none">{value}</p>
        <p className="text-xs text-stone-400 mt-1.5">
          {label}{sub ? <span className="text-stone-500"> · {sub}</span> : null}
        </p>
      </div>
    </div>
  );
}

export function Card({ children, pad = "p-4" }: { children: ReactNode; pad?: string }) {
  return (
    <div
      className={`rounded-2xl ${pad} border border-white/10 bg-[#1b1713] transition-colors hover:border-white/20`}
    >
      {children}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] py-10 text-center text-sm text-stone-400">
      {text}
    </p>
  );
}

export function InfoCard({ title, text }: { title: string; text: string }) {
  const { reload } = useEtsyData();
  return (
    <div className="max-w-xl rounded-2xl border border-orange-400/20 bg-orange-500/5 p-5 sm:p-6">
      <div className="flex items-start gap-3 min-w-0">
        <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5 text-orange-400" />
        <div>
          <p className="mb-1 font-semibold text-white">{title}</p>
          <p className="text-sm leading-relaxed text-stone-400">{text}</p>
          <button onClick={reload} className="mt-4 rounded-lg border border-orange-400/30 px-3 py-2 text-xs font-semibold text-orange-300 hover:bg-orange-400/10 focus-visible:outline-2 focus-visible:outline-orange-400">Yeniden dene</button>
        </div>
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    active: "#22c55e", new: "#3b82f6", pending: "#f59e0b", draft: "#a8a29e",
    error: "#ef4444", preparing: "#f59e0b", shipped: "#8b5cf6", delivered: "#22c55e",
    cancelled: "#ef4444", inactive: "#a8a29e", paused: "#f59e0b",
  };
  const c = map[status] ?? "#a8a29e";
  return (
    <span
      className="text-[10px] font-medium rounded-full px-2 py-0.5 capitalize flex-shrink-0"
      style={{ color: c, border: `1px solid ${c}55`, background: `${c}14` }}
    >
      {status}
    </span>
  );
}
