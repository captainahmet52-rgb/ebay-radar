"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { HomeOverview, OverviewSales } from "@/lib/home-overview-types";
import { money, Say } from "./veri";

const adet = (n: number) => Math.round(n).toLocaleString("tr-TR");
const yuzde = (n: number | null) => (n == null ? "—" : `%${n.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`);

export function Hata({ metin, onRetry }: { metin: string; onRetry: () => void }) {
  return (
    <div className="ln-card ln-gb-hata" role="alert">
      <p>{metin}</p>
      <button type="button" className="ln-btn ln-btn-line" onClick={onRetry}>Tekrar dene</button>
    </div>
  );
}

function Sayi({ ad, children, not, buyuk }: { ad: string; children: ReactNode; not?: string; buyuk?: boolean }) {
  return (
    <div className={buyuk ? "ln-gb-en" : undefined}>
      <dt>{ad}</dt>
      <dd className="ln-gb-sayi">{children}</dd>
      {not && <dd className="ln-gb-not">{not}</dd>}
    </div>
  );
}

function SatisSatiri({ s, coklu }: { s: OverviewSales; coklu: boolean }) {
  const para = (n: number) => money(n, s.currency);
  return (
    <>
      {coklu && <h4>{s.currency} satışları</h4>}
      <dl>
        <Sayi ad="Sipariş"><Say value={s.orders} format={adet} /></Sayi>
        <Sayi ad="Ciro" not={`eBay ücreti ve reklam ${para(s.fees)}`}><Say value={s.revenue} format={para} /></Sayi>
        <Sayi ad="Ürün maliyeti"><Say value={s.cost} format={para} /></Sayi>
        <Sayi ad="Kâr" buyuk><Say value={s.profit} format={para} /></Sayi>
      </dl>
      {s.unknown > 0 && <p className="ln-gb-not">{s.unknown} siparişin maliyeti belli değil; kâra katılmadı.</p>}
    </>
  );
}

function Satis({ data }: { data: HomeOverview }) {
  const bos: OverviewSales = { currency: data.limits[0]?.currency ?? "USD", orders: 0, revenue: 0, cost: 0, fees: 0, profit: 0, unknown: 0 };
  const satirlar = data.sales.length ? data.sales : [bos];
  return (
    <section className="ln-renk ln-z1 ln-gb-grup ln-gb-satis">
      <h3>Satış</h3>
      {satirlar.map((s) => <SatisSatiri key={s.currency} s={s} coklu={satirlar.length > 1} />)}
      {!data.sales.length && <p>Bu dönemde sipariş yok.</p>}
    </section>
  );
}

function Trafik({ traffic }: { traffic: HomeOverview["traffic"] }) {
  return (
    <section className="ln-renk ln-z5 ln-gb-grup">
      <h3>Trafik, son 30 gün</h3>
      {traffic ? (
        <dl>
          <Sayi ad="Gösterim"><Say value={traffic.impressions} format={adet} /></Sayi>
          <Sayi ad="Görüntülenme"><Say value={traffic.views} format={adet} /></Sayi>
          <Sayi ad="Tıklama oranı">{yuzde(traffic.ctrPct)}</Sayi>
          <Sayi ad="Dönüşüm">{yuzde(traffic.conversionPct)}</Sayi>
        </dl>
      ) : (
        <p>eBay trafik raporu henüz okunmadı.</p>
      )}
    </section>
  );
}

function Ilanlar({ data }: { data: HomeOverview }) {
  const { listings: l, autoOrder: o, storeCount } = data;
  return (
    <section className="ln-renk ln-z3 ln-gb-grup">
      <h3>İlanlar ve otomatik sipariş</h3>
      <dl>
        <Sayi ad="Yayındaki ilan"><Link href="/dashboard/listings"><Say value={l.active} format={adet} /></Link></Sayi>
        <Sayi ad="Bugün yüklenen"><Say value={l.uploadedToday} format={adet} /></Sayi>
        <Sayi ad="Yükleyen mağaza"><Link href="/dashboard/auto-upload">{l.automationOn} / {storeCount}</Link></Sayi>
        <Sayi ad="Cüzdan"><Link href="/dashboard/wallet"><Say value={o.balanceUsd} /></Link></Sayi>
      </dl>
      <p className="ln-gb-not">
        {o.enabled
          ? `Otomatik sipariş açık: ${adet(o.waiting)} sırada, ${adet(o.placed)} alındı, ${money(o.spentUsd)} harcandı`
          : "Otomatik sipariş kapalı"}
      </p>
    </section>
  );
}

export function Gruplar({ data }: { data: HomeOverview }) {
  return (
    <div className="ln-gb-gruplar">
      <Satis data={data} />
      <Trafik traffic={data.traffic} />
      <Ilanlar data={data} />
    </div>
  );
}
