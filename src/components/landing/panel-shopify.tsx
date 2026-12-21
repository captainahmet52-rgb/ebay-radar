"use client";

import { Checks, Num, OrderGrid, PlatformSet, type OrderData } from "./panel-parts";
import type { SetState } from "./panel-ebay";
import { cssVars } from "./roving";

const FLOW_L = ["Taşıma çantası seti, 3 parça", "Katlanabilir depolama kutusu, 6'lı", "Etiket yazıcı rulosu, 10 rulo", "Bayrak sergileme kutusu"];
const FLOW_R: [cls: string, text: string][] = [
  ["b-ok", "Yüklendi"],
  ["b-ok", "Yüklendi"],
  ["b-go", "AI metni yazılıyor"],
  ["b-wait", "Görseller hazırlanıyor"],
];

const BREAKDOWN: [label: string, color: string, w: string, value: number][] = [
  ["Ürün maliyeti", "var(--octo)", "44.3%", 12.4],
  ["Reklam payı", "var(--rose)", "20%", 5.6],
  ["Kargo ve ücretler", "var(--cap)", "14.3%", 4],
  ["Kâr payı", "var(--tag)", "21.4%", 6],
];

const KPIS: [label: string, to: number, dec: number, unit: string][] = [
  ["Harcama", 412, 0, "$"],
  ["Satış", 1265, 0, "$"],
  ["Satış / harcama", 3.1, 1, "kat"],
];

const DAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

const ORDERS: OrderData[] = [
  { id: "Sipariş #1042", when: "Bugün 08:30", name: "D*** M.", item: "Etiket yazıcı rulosu, 10 rulo", amt: "28,00 $", badge: ["b-ok", "Takip gönderildi"], labels: ["Sipariş geldi", "Stok kontrolü", "Tedarikçiye iletildi", "Takip gönderildi"], done: 4 },
  { id: "Sipariş #1043", when: "Bugün 10:05", name: "S*** T.", item: "Taşıma çantası seti, 3 parça", amt: "63,40 $", badge: ["b-wait", "Stok sorunu"], labels: ["Sipariş geldi", "Stokta yok, beklemede", "Tedarikçiye iletildi", "Takip gönderildi"], done: 1, bars: 2, now: true },
  { id: "Sipariş #1044", when: "Az önce", name: "B*** Ö.", item: "Bayrak sergileme kutusu", amt: "36,90 $", badge: ["b-go", "Stok kontrolü"], labels: ["Sipariş geldi", "Stok kontrol ediliyor", "Tedarikçiye iletildi", "Takip gönderildi"], done: 1, now: true },
];

function Flow() {
  return (
    <div className="two">
      <div className="card">
        <h4>Ortak depodan mağazana</h4>
        <div className="flow">
          <ul>
            {FLOW_L.map((t, k) => <li key={t} className="stg" style={cssVars({ "--d": k })}>{t}</li>)}
          </ul>
          <svg className="flow-a" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" /></svg>
          <ul>
            {FLOW_R.map(([cls, t], k) => <li key={t + k} className="stg" style={cssVars({ "--d": k + 2 })}><span className={`badge ${cls}`}>{t}</span></li>)}
          </ul>
        </div>
      </div>
      <div className="card">
        <h4>Mağaza kurulumu</h4>
        <Checks items={["Depo bağlantısı açık", "İade ve kargo politikaları kuruldu", "Hakkımızda ve iletişim sayfaları hazır", "İlk ürünler yayında"]} />
      </div>
    </div>
  );
}

function AdChart() {
  return (
    <svg className="adchart" viewBox="0 0 320 150" role="img" aria-label="Son 7 günde reklam harcaması ve satış çizgi grafiği (örnek)">
      <defs>
        <linearGradient id="adg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2FBF8F" stopOpacity=".35" />
          <stop offset="1" stopColor="#2FBF8F" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke="rgba(255,255,255,.08)"><path d="M14 20h284M14 60h284M14 100h284" /></g>
      <path className="ad-area" d="M14 92L60 78L106 70L152 74L198 50L244 42L290 28V118H14z" fill="url(#adg)" />
      <path className="ad-line a2" pathLength={1} d="M14 92L60 78L106 70L152 74L198 50L244 42L290 28" stroke="#2FBF8F" />
      <path className="ad-line a1" pathLength={1} d="M14 112L60 110L106 106L152 108L198 104L244 104L290 100" stroke="#F2B705" />
      <g fill="#AAA1D2" fontSize="10" textAnchor="middle" fontFamily="var(--font-figtree),Figtree,sans-serif">
        {DAYS.map((d, k) => <text key={d} x={14 + k * 46} y="140">{d}</text>)}
      </g>
    </svg>
  );
}

function PriceAndAds() {
  return (
    <div className="two">
      <div className="card">
        <h4>Fiyat dökümü, reklam payı dahil</h4>
        <div className="stack" aria-hidden="true">
          {BREAKDOWN.map(([l, c, w], k) => <span key={l} className="fill" style={cssVars({ "--w": w, "--c": c, "--d": k })} />)}
        </div>
        <ul className="legend">
          {BREAKDOWN.map(([l, c, , v], k) => (
            <li key={l} className="stg" style={cssVars({ "--d": k + 1, "--c": c })}><i />{l}<b><Num to={v} dec={2} /> $</b></li>
          ))}
        </ul>
        <div className="sep" />
        <div className="tot"><span>Satış fiyatı</span><b><Num to={28} dec={2} /> $</b></div>
      </div>
      <div className="card">
        <h4>Meta reklamları, son 7 gün</h4>
        <div className="ad-k">
          {KPIS.map(([l, to, dec, unit]) => (
            <div key={l}><span className="hint" style={{ margin: 0 }}>{l}</span><div className="big"><Num to={to} dec={dec} /> {unit}</div></div>
          ))}
        </div>
        <AdChart />
        <div className="ad-l"><span><i style={{ background: "var(--cap)" }} />Harcama</span><span><i style={{ background: "var(--tag)" }} />Satış</span></div>
      </div>
    </div>
  );
}

function Orders() {
  return (
    <>
      <div className="card note stg" style={cssVars({ "--d": 0 })}>
        <span className="badge b-ok">Müşteri koruması açık</span>
        <span>Stok sorunu olan sipariş beklemeye alınır, alıcı mağdur edilmez.</span>
      </div>
      <OrderGrid orders={ORDERS} start={1} className="ords-gap" />
    </>
  );
}

export function PanelShopify(p: SetState) {
  return (
    <PlatformSet id="shopify" label="Shopify panel bölümleri" tabs={["Ürün akışı", "Fiyat ve reklam", "Siparişler"]} {...p}>
      <Flow />
      <PriceAndAds />
      <Orders />
    </PlatformSet>
  );
}
