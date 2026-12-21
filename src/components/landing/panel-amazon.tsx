"use client";

import { Checks, Meter, Num, OrderGrid, PlatformSet, type OrderData } from "./panel-parts";
import type { SetState } from "./panel-ebay";
import { cssVars } from "./roving";

const MARKETS: [code: string, name: string, n: number][] = [
  ["US", "ABD pazarı", 186],
  ["UK", "İngiltere pazarı", 98],
  ["DE", "Almanya pazarı", 28],
];

const STATS: [label: string, n: number, w: string, color?: string][] = [
  ["Depoda uygun ürün", 1248, "100%"],
  ["Listelenen", 312, "25%"],
  ["Marka ve kısıt kontrolünde elenen", 87, "7%", "var(--rose)"],
];

const BREAKDOWN: [label: string, color: string, value: number][] = [
  ["Amazon maliyeti", "var(--octo)", 14.2],
  ["Pazar ücreti", "var(--sky)", 3.1],
  ["Kargo", "var(--cap)", 4.5],
  ["Kâr payı", "var(--tag)", 6.2],
];
const BREAKDOWN_W = ["50.7%", "11.1%", "16.1%", "22.1%"];

const ORDERS: OrderData[] = [
  { id: "Sipariş 113-4821907-5530642", when: "Bugün 09:03", name: "R*** D.", item: "Katlanabilir depolama kutusu, 6'lı", amt: "28,00 $", badge: ["b-ok", "Kargoda"], labels: ["Sipariş geldi", "Yeniden doğrulandı", "Amazon'dan alındı", "Kargoda"], done: 4 },
  { id: "Sipariş 113-4821911-2207819", when: "Bugün 10:21", name: "K*** B.", item: "Taşıma çantası seti, 3 parça", amt: "54,90 $", badge: ["b-go", "Sipariş anında yeniden doğrulandı"], labels: ["Sipariş geldi", "Yeniden doğrulandı", "Alım hazır", "Kargoda"], done: 2, now: true },
  { id: "Sipariş 113-4821915-9041377", when: "Az önce", name: "L*** Y.", item: "Bayrak sergileme kutusu, cam kapaklı", amt: "36,90 $", badge: ["b-wait", "Otomatik alım kapalı, onay bekliyor"], labels: ["Sipariş geldi", "Yeniden doğrulandı", "Onayını bekliyor", "Kargoda"], done: 2 },
];

function Overview() {
  return (
    <div className="two">
      <div className="card">
        <h4>Ortak depodan listeleme</h4>
        {STATS.map(([label, n, w, color], k) => (
          <div key={label} className="stat">
            <div className="stat-top"><span>{label}</span><b><Num to={n} /></b></div>
            <Meter w={w} d={k} color={color} />
          </div>
        ))}
      </div>
      <div className="ov-col">
        <div className="card">
          <h4>Pazarlar</h4>
          <div className="mks">
            {MARKETS.map(([code, name, n], k) => (
              <div key={code} className="mk stg" style={cssVars({ "--d": k })}><b>{code}</b><span>{name}</span><em><Num to={n} /></em></div>
            ))}
          </div>
        </div>
        <div className="card">
          <h4>Her üründe yapılanlar</h4>
          <Checks start={3} items={["Marka kontrolü", "Kısıtlı ürün kontrolü", "Pazara özel maliyet fiyatı", "Stok ve fiyat eşitleme"]} />
        </div>
      </div>
    </div>
  );
}

function Pricing() {
  return (
    <div className="card">
      <h4>Fiyat dökümü, ABD pazarı</h4>
      <div className="pp-head">
        <div className="big">Katlanabilir depolama kutusu, 6&apos;lı</div>
        <span className="mkchips"><span className="on">US</span><span>UK</span><span>DE</span></span>
      </div>
      <div className="stack" aria-hidden="true">
        {BREAKDOWN.map(([l, c], k) => <span key={l} className="fill" style={cssVars({ "--w": BREAKDOWN_W[k], "--c": c, "--d": k })} />)}
      </div>
      <ul className="legend">
        {BREAKDOWN.map(([l, c, v], k) => (
          <li key={l} className="stg" style={cssVars({ "--d": k + 1, "--c": c })}><i />{l}<b><Num to={v} dec={2} /> $</b></li>
        ))}
      </ul>
      <div className="sep" />
      <div className="tot"><span>Satış fiyatı</span><b><Num to={28} dec={2} /> $</b></div>
      <p className="hint">Her pazarın maliyeti ayrı hesaplanır. UK ve DE için fiyat farklı çıkar.</p>
    </div>
  );
}

export function PanelAmazon(p: SetState) {
  return (
    <PlatformSet id="amazon" label="Amazon panel bölümleri" tabs={["Genel bakış", "Fiyatlandırma", "Siparişler"]} {...p}>
      <Overview />
      <Pricing />
      <OrderGrid orders={ORDERS} />
    </PlatformSet>
  );
}
