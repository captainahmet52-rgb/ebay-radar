"use client";

import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import useSWR from "swr";
import { Activity, AlertTriangle, ShieldCheck, Stethoscope } from "lucide-react";
import { fetcher } from "@/lib/fetcher";
import { MetricBars } from "./metric-bars";
import { RotationPanel } from "./rotation-panel";
import { RotationHistory } from "./rotation-history";
import {
  LEVEL_LABEL,
  SHIELD_LABEL,
  formatDate,
  type HealthAccountOption,
  type HealthDetail,
} from "./types";

const card = "bg-slate-900/50 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-4 sm:p-6";

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-xl bg-slate-800/40 border border-slate-700/50 p-4">
      <p className="text-2xl font-bold text-white">{value}</p>
      <p className="text-sm text-slate-200 mt-0.5">{label}</p>
      <p className="text-[11px] text-slate-500 mt-1">{hint}</p>
    </div>
  );
}

export default function HealthPage() {
  const { data: list } = useSWR<{ data: HealthAccountOption[] }>("/api/health/accounts", fetcher);
  const accounts = useMemo(() => list?.data ?? [], [list]);
  const [selected, setSelected] = useState<string | null>(null);
  const [reconnected, setReconnected] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    setReconnected(new URLSearchParams(window.location.search).get("success") === "reconnected");
  }, []);
  useEffect(() => {
    if (!selected && accounts.length > 0) setSelected(accounts[0].id);
  }, [accounts, selected]);

  const { data: detailRes, isLoading, mutate } = useSWR<{ data: HealthDetail }>(
    selected ? `/api/health/${selected}` : null,
    fetcher
  );
  const d = detailRes?.data;

  async function reconnect() {
    setConnecting(true);
    try {
      const res = await fetch("/api/ebay/connect");
      const j = await res.json();
      if (j.url) window.location.href = j.url;
      else throw new Error();
    } catch {
      alert("eBay bağlantısı başlatılamadı. Tekrar dene.");
      setConnecting(false);
    }
  }

  const level = d?.sellerLevel ? LEVEL_LABEL[d.sellerLevel] : null;
  const shield = d ? SHIELD_LABEL[d.shield.mode] : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-6 max-w-5xl mx-auto"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-violet-400" /> Hesap Kalkanı
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Satıcı hesabını kısıtlanmadan koru, ölü ilanı kapatmadan önce tedavi et.
          </p>
        </div>
        {accounts.length > 1 && (
          <select
            value={selected ?? ""}
            onChange={(e) => setSelected(e.target.value)}
            aria-label="Mağaza seç"
            className="w-full sm:w-auto rounded-xl bg-slate-800/60 border border-slate-700 px-3 py-2.5 sm:py-2 text-sm text-white"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.ebayUserId} ({a.marketplace.replace("EBAY_", "")})
              </option>
            ))}
          </select>
        )}
      </div>

      {reconnected && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          Bağlantı yenilendi. Kalkan verisi bir sonraki turda (veya &quot;Şimdi çalıştır&quot; ile) dolar.
        </div>
      )}

      {d?.needsReconnect && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-amber-100 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Hesap Kalkanı için mağazayı yeniden bağla (Bağlantıyı Yenile). eBay&apos;den ilan trafiği ve satıcı standartları
            izni gerekiyor.
          </p>
          <button
            onClick={reconnect}
            disabled={connecting}
            className="w-full sm:w-auto min-h-10 sm:min-h-0 rounded-xl px-4 py-2 text-sm font-medium bg-amber-500 text-[#1B1340] hover:bg-amber-400 disabled:opacity-50 transition"
          >
            {connecting ? "Yönlendiriliyor…" : "Bağlantıyı Yenile"}
          </button>
        </div>
      )}

      {accounts.length === 0 && list && (
        <div className={card}>
          <p className="text-slate-400 text-sm">Henüz bağlı mağaza yok. Mağazalarım sayfasından eBay mağazanı bağla.</p>
        </div>
      )}

      {isLoading && <div className="shimmer h-64 rounded-2xl" />}

      {d && !isLoading && (
        <>
          <div className="grid gap-4 sm:gap-6 md:grid-cols-2">
            <div className={card}>
              <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
                <Activity className="h-4 w-4 text-violet-400" /> Kalkan durumu
              </h2>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {level ? (
                  <span className={`px-3 py-1 rounded-full text-xs border ${level.cls}`}>{level.text}</span>
                ) : (
                  <span className="px-3 py-1 rounded-full text-xs border border-slate-600 text-slate-400">
                    Seviye bilinmiyor
                  </span>
                )}
                {shield && (
                  <span className={`px-3 py-1 rounded-full text-xs border ${shield.cls}`}>Kalkan: {shield.text}</span>
                )}
              </div>
              <p className="mt-4 text-sm text-slate-200">{d.shield.reason ?? "Henüz kontrol edilmedi."}</p>
              <p className="mt-2 text-xs text-violet-300">{d.shield.effect}</p>
              <p className="mt-3 text-[11px] text-slate-500">Son kontrol: {formatDate(d.healthCheckedAt)}</p>
            </div>

            <div className={card}>
              <h2 className="text-sm font-semibold text-slate-300 mb-4">Metrikler ve eBay sınırları</h2>
              <MetricBars metrics={d.metrics} />
            </div>
          </div>

          <div className={card}>
            <h2 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
              <Stethoscope className="h-4 w-4 text-violet-400" /> İlan Doktoru (son {d.doctor.windowDays} gün)
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Stat label="Tedavi edilen" value={d.doctor.treated} hint="Başlık yenilenen / fiyatı hafif düşürülen" />
              <Stat label="İyileşen" value={d.doctor.recovered} hint="Tedaviden sonra satış geldi veya aramada görünür oldu" />
              <Stat label="Rotasyonla kapanan" value={d.doctor.rotated} hint="Tedaviye cevap vermeyen ölü ilanlar" />
            </div>
          </div>

          <div className={card}>
            <h2 className="text-sm font-semibold text-slate-300 mb-4">Rotasyon ayarları</h2>
            <RotationPanel
              accountId={d.account.id}
              rotation={d.rotation}
              disabled={d.needsReconnect}
              onChanged={() => void mutate()}
            />
          </div>

          <div className={card}>
            <h2 className="text-sm font-semibold text-slate-300 mb-4">Rotasyon geçmişi</h2>
            <RotationHistory accountId={d.account.id} />
          </div>
        </>
      )}
    </motion.div>
  );
}
