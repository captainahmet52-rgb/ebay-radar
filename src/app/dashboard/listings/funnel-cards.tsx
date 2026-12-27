"use client";

import { useState } from "react";
import useSWR from "swr";
import { Eye, MousePointerClick, ShoppingCart, TrendingUp } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { FUNNEL_HINT, type Funnel } from "@/lib/listing-health/funnel";

interface TrafficResponse {
  data: {
    windowDays: number;
    listingsWithData: number;
    activeListings: number;
    storesWithoutData: { id: string; name: string; activeListings: number; reason: string }[];
    trafficAt: string | null;
    funnel: Funnel;
  };
}

// eBay trafik verisi yalnız son 30 günlük pencere olarak saklanır; 7/90 gün için gerçek veri yok.
const PERIODS = [
  { days: 7, available: false },
  { days: 30, available: true },
  { days: 90, available: false },
] as const;

function fmt(n: number): string {
  return n.toLocaleString("tr-TR");
}

function pct(n: number | null): string {
  return n === null ? "—" : `%${n.toString().replace(".", ",")}`;
}

function Card({ icon, label, value, sub, className = "" }: { icon: React.ReactNode; label: string; value: string; sub?: string; className?: string }) {
  return (
    <div className={`ln-huni-kart bg-slate-900/50 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-4 hover:border-violet-500/30 transition-colors ${className}`}>
      <div className="flex items-center gap-2 text-xs text-slate-400">
        {icon}
        {label}
      </div>
      <p className="text-xl sm:text-2xl font-bold text-white mt-2">{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

export function FunnelCards() {
  const [period, setPeriod] = useState<number>(30);
  const { data, isLoading } = useSWR<TrafficResponse>("/api/listings/traffic", fetcher);
  const t = data?.data;

  return (
    <section className="ln-huni space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="ln-bolum">İlan hunisi</h2>
        <div className="flex items-center gap-1.5">
          {PERIODS.map((p) => (
            <button
              key={p.days}
              disabled={!p.available}
              onClick={() => setPeriod(p.days)}
              title={p.available ? undefined : "Şimdilik yalnız son 30 günlük eBay verisi tutuluyor"}
              aria-pressed={period === p.days}
              className={`min-h-10 px-3 py-1 rounded-full text-xs border transition ${
                period === p.days
                  ? "bg-violet-600 border-violet-500 text-white"
                  : "bg-slate-800/60 border-slate-700 text-slate-400 disabled:opacity-40"
              }`}
            >
              {p.days} gün
            </button>
          ))}
        </div>
      </div>

      {isLoading || !t ? (
        <div className="shimmer h-24 rounded-2xl" />
      ) : t.listingsWithData === 0 ? (
        <p className="text-sm text-slate-300 bg-slate-900/50 border border-slate-700/50 rounded-2xl p-4">
          Veri yok: henüz trafik verisi gelmedi. Hesap Kalkanı günlük turda (05:00 UTC) eBay&apos;den ilan trafiğini çeker.
        </p>
      ) : (
        <div className="ln-huni-izgara grid gap-2 grid-cols-2 lg:grid-cols-5">
          <Card icon={<Eye className="h-3.5 w-3.5" />} label="Gösterim" value={fmt(t.funnel.impressions)} sub="aramada görünme" />
          <Card icon={<MousePointerClick className="h-3.5 w-3.5" />} label="Görüntülenme" value={fmt(t.funnel.views)} sub="ilana tıklama" />
          <Card icon={<ShoppingCart className="h-3.5 w-3.5" />} label="Satış" value={fmt(t.funnel.sales)} sub="tamamlanan işlem" />
          <Card icon={<TrendingUp className="h-3.5 w-3.5" />} label="Tıklama oranı" value={pct(t.funnel.ctrPct)} sub="görüntülenme / gösterim" />
          <Card icon={<TrendingUp className="h-3.5 w-3.5" />} label="Dönüşüm" value={pct(t.funnel.conversionPct)} sub="satış / görüntülenme" className="col-span-2 lg:col-span-1" />
        </div>
      )}
      {t && t.storesWithoutData.length > 0 && (
        <ul className="text-xs text-amber-300 space-y-1">
          {t.storesWithoutData.map((s) => (
            <li key={s.id}>
              {s.name}: veri yok ({fmt(s.activeListings)} aktif ilan toplamlara dahil değil). Sebep: {s.reason}.
            </li>
          ))}
        </ul>
      )}
      <p className="ln-not">
        Son 30 gün{t ? ` · ${fmt(t.activeListings)} aktif ilanın ${fmt(t.listingsWithData)} tanesinde veri var` : ""}. {FUNNEL_HINT}
      </p>
    </section>
  );
}
