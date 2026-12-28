"use client";

import { useState, type CSSProperties } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/fetcher";
import { OVERVIEW_PERIODS, type HomeOverview, type OverviewLimit, type OverviewPeriod } from "@/lib/home-overview-types";
import { money } from "./veri";
import { Gruplar, Hata } from "./genel-bakis-gruplar";
import { Magazalar } from "./genel-bakis-magazalar";
import "@/components/layout/panel-genel.css";

const DONEM: Record<OverviewPeriod, string> = { month: "Bu ay", last_month: "Geçen ay", "90d": "Son 90 gün" };

const tam = (n: number) => Math.round(n).toLocaleString("tr-TR");
// Limit tutarlarında kuruş gürültü yapar
const yuvarlak = (n: number, c: string) => money(Math.round(n), c).replace(",00", "");

function Cubuk({ ad, used, limit, format, yaklasik }: { ad: string; used: number; limit: number; format: (n: number) => string; yaklasik: boolean }) {
  const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
  const dolu = pct >= 90;
  const metin = `${yaklasik ? "≈ " : ""}${format(used)} / ${format(limit)} · %${pct}`;
  return (
    <div className={`ln-gb-cubuk${dolu ? " ln-gb-uyari" : ""}`}>
      <p><b>{ad}</b> <span>{metin}</span></p>
      <div className="ln-gb-yol" role="progressbar" aria-label={`${ad} limiti`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(pct, 100)} aria-valuetext={metin}>
        <i style={{ "--oran": Math.min(pct, 100) / 100 } as CSSProperties} />
      </div>
      {dolu && <small>Limite yaklaşıyor</small>}
    </div>
  );
}

function Limitler({ limits }: { limits: OverviewLimit[] }) {
  return (
    <section className="ln-card ln-gb-limit">
      <h3>eBay limitin (bu ay)</h3>
      {!limits.length && <p>eBay limitin henüz okunmadı.</p>}
      {limits.map((l) => (
        <div key={l.currency} className="ln-gb-ikili">
          <Cubuk ad={limits.length > 1 ? `Adet (${l.currency})` : "Adet"} used={l.qtyUsed} limit={l.qtyLimit} format={tam} yaklasik={!l.exact} />
          <Cubuk ad={limits.length > 1 ? `Tutar (${l.currency})` : "Tutar"} used={l.amountUsed} limit={l.amountLimit} format={(n) => yuvarlak(n, l.currency)} yaklasik={!l.exact} />
        </div>
      ))}
      {limits.some((l) => !l.exact) && <p className="ln-gb-not">Yaklaşık: eBay&apos;in kendi sayısı henüz okunmadı.</p>}
      <p className="ln-gb-not">eBay satışa koyduğun her adedi sayar; 2 stoklu ilan 2 adettir.</p>
    </section>
  );
}

function Ozet({ period }: { period: OverviewPeriod }) {
  const { data, error, mutate } = useSWR<HomeOverview>(`/api/dashboard/overview?period=${period}`, fetcher, { keepPreviousData: true });
  const eski = data?.period !== period;
  if (error && eski) return <Hata metin="Genel bakış yüklenemedi." onRetry={() => mutate()} />;
  if (!data) return <div className="ln-gb-iskelet ln-gb-iskelet-ozet animate-pulse" role="status" aria-label="Genel bakış yükleniyor" />;
  return (
    <div className="ln-gb-veri" aria-busy={eski}>
      <Limitler limits={data.limits} />
      <Gruplar data={data} />
    </div>
  );
}

export function GenelBakis() {
  const [period, setPeriod] = useState<OverviewPeriod>("month");
  // Aynı anahtar Ozet ile paylaşılır; ikinci istek gitmez
  const { data } = useSWR<HomeOverview>(`/api/dashboard/overview?period=${period}`, fetcher, { keepPreviousData: true });
  return (
    <section className="ln-gb" aria-labelledby="ln-gb-baslik">
      <div className="ln-gb-bas">
        <h2 id="ln-gb-baslik">Genel Bakış</h2>
        {data && <small>{data.storeCount} mağaza</small>}
        <div className="ln-secim" role="group" aria-label="Dönem">
          {OVERVIEW_PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={p === period} onClick={() => setPeriod(p)}>{DONEM[p]}</button>
          ))}
        </div>
      </div>
      <Ozet period={period} />
      <Magazalar />
    </section>
  );
}
