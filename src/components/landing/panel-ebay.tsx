"use client";

import { useRef, useState } from "react";
import { Checks, Meter, Num, OrderGrid, PlatformSet, Spark, type OrderData } from "./panel-parts";
import { cssVars, roveTarget } from "./roving";

export interface SetState {
  tab: number;
  onTab: (i: number) => void;
  active: boolean;
  live: boolean;
}

const DEPOT = [
  { l: "Prime depo", note: "Yalnız Prime depodaki ürünler mağazana yüklenir." },
  { l: "Normal depo", note: "Yalnız normal depodaki ürünler mağazana yüklenir." },
  { l: "Karışık", note: "Her iki depodan da ürün yüklenir, önce Prime depo gelir." },
];

const FUNNEL: [label: string, w: string, cls: string, n: number, conv?: [string, string]][] = [
  ["Gösterim", "100%", "f1", 12480, ["tıklama oranı", "%4,9"]],
  ["Tıklama", "62%", "f2", 614, ["izlemeye alma oranı", "%9,3"]],
  ["İzleyen", "36%", "f3", 57, ["satışa dönüşme oranı", "%15,8"]],
  ["Satış", "15%", "f4", 9],
];

const LISTINGS: [initial: string, bg: string, title: string, price: string, views: string, watchers: number, trend: number[]][] = [
  ["T", "#F2B705", "Taşıma çantası seti, 3 parça", "55,99 $", "3.412", 14, [4, 7, 6, 10, 9, 14, 13, 19, 22]],
  ["D", "#A57BF0", "Katlanabilir depolama kutusu, 6'lı", "41,99 $", "2.870", 11, [8, 6, 9, 8, 12, 11, 15, 14, 17]],
  ["E", "#2FBF8F", "Etiket yazıcı rulosu, 10 rulo", "22,49 $", "3.905", 17, [5, 9, 8, 13, 16, 15, 20, 23, 24]],
  ["B", "#2A9DF4", "Bayrak sergileme kutusu, cam kapaklı", "36,90 $", "1.236", 8, [10, 12, 9, 11, 10, 13, 12, 15, 14]],
  ["S", "#F7D45E", "Şeffaf saklama kutusu, kapaklı", "29,95 $", "1.057", 7, [14, 12, 13, 9, 10, 8, 9, 6, 7]],
];

const LOG: [kind: string, time: string, title: string, text: string][] = [
  ["k-price", "09:42", "Fiyat değişti", "Amazon fiyatı 23,97 $ → 25,40 $, eBay fiyatı 35,08 $ → 36,90 $ yapıldı"],
  ["k-out", "09:15", "Stok bitti", "Stok bitti, ilan miktarı 0 yapıldı: Bayrak sergileme kutusu"],
  ["k-back", "08:50", "Stok geri geldi", "Stok geri geldi, ilan açıldı: Etiket yazıcı rulosu, 10 rulo"],
  ["k-price", "08:21", "Fiyat değişti", "Amazon fiyatı 29,44 $ → 27,10 $, eBay fiyatı 55,99 $ kaldı"],
  ["k-new", "08:05", "Yeni ilan", "Taşıma çantası seti yayında, ABD konumlu"],
  ["k-out", "07:38", "Stok bitti", "Stok bitti, ilan miktarı 0 yapıldı: Şeffaf saklama kutusu"],
];

const ORDERS: OrderData[] = [
  { id: "Sipariş 14-10237-65201", when: "Bugün 08:12", name: "J*** S.", item: "Etiket yazıcı rulosu, 10 rulo", amt: "22,49 $", badge: ["b-ok", "Takip yüklendi"], labels: ["Sipariş geldi", "Amazon'dan alındı", "Kargoda", "Takip yüklendi"], done: 4 },
  { id: "Sipariş 14-10236-18840", when: "Dün 21:47", name: "M*** T.", item: "Taşıma çantası seti, 3 parça", amt: "55,99 $", badge: ["b-go", "Kargoda"], labels: ["Sipariş geldi", "Amazon'dan alındı", "Kargoda", "Takip yüklenecek"], done: 3, now: true },
  { id: "Sipariş 14-10238-40977", when: "Az önce", name: "A*** K.", item: "Katlanabilir depolama kutusu, 6'lı", amt: "41,99 $", badge: ["b-wait", "Amazon'dan alınıyor"], labels: ["Sipariş geldi", "Amazon'dan alınıyor", "Kargoda", "Takip yüklendi"], done: 1, now: true },
];

/** Depo kaynağı seçici: tek seçimli radiogroup. */
function DepotSource() {
  const [i, setI] = useState(2);
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="card">
      <h4 id="depo-l">Depo kaynağı</h4>
      <div className="seg" role="radiogroup" aria-labelledby="depo-l">
        {DEPOT.map((d, k) => (
          <button
            key={d.l}
            ref={(el) => {
              btns.current[k] = el;
            }}
            type="button"
            role="radio"
            aria-checked={i === k}
            tabIndex={i === k ? 0 : -1}
            onClick={() => setI(k)}
            onKeyDown={(e) => {
              const t = roveTarget(e.key, k, DEPOT.length);
              if (t === null) return;
              e.preventDefault();
              setI(t);
              btns.current[t]?.focus();
            }}
          >
            {d.l}
          </button>
        ))}
      </div>
      <p className="seg-note" aria-live="polite">{DEPOT[i].note}</p>
    </div>
  );
}

function Overview() {
  return (
    <div className="ov">
      <div className="card">
        <h4>Limit kullanımı</h4>
        <div className="ringrow">
          <div className="rgauge" style={cssVars({ "--off": 322 })}>
            <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="bg" cx="60" cy="60" r="52" /><circle className="fg" cx="60" cy="60" r="52" /></svg>
            <div className="rgauge-n"><span><Num to={71} /><small>/ 5.000 ilan</small></span></div>
          </div>
          <div>
            <div className="big"><Num to={71} /> <small>ilan açık</small></div>
            <p className="hint">Limitinde 4.929 ilanlık yer var.</p>
          </div>
        </div>
        <div className="sep" />
        <div className="big"><Num to={1840} /> $ <small>/ 50.000 $</small></div>
        <p className="hint">Aylık satış tutarı limiti</p>
        <Meter w="3.7%" />
        <div className="sep" />
        <div className="big"><Num to={20} /> <small>/ 20 ilan</small></div>
        <p className="hint">Bugünkü yükleme tamamlandı</p>
        <div className="ticks" aria-hidden="true">{Array.from({ length: 20 }, (_, k) => <i key={k} />)}</div>
      </div>
      <div className="ov-col">
        <DepotSource />
        <div className="card">
          <h4>Kurulum günlüğü</h4>
          <Checks items={["Mağaza bağlandı", "Politikalar kuruldu", "Konum ABD olarak ayarlandı", "İlk ilanlar yayında"]} />
        </div>
      </div>
    </div>
  );
}

function Listings() {
  return (
    <>
      <div className="card">
        <h4>Son 30 gün</h4>
        <div className="fn">
          {FUNNEL.map(([label, w, cls, n, conv], k) => (
            <div key={label} style={{ display: "contents" }}>
              <div className={`fn-row ${cls}`}>
                <span className="fn-l">{label}</span>
                <div className="fn-bar">
                  <span className="fill" style={cssVars({ "--w": w, "--d": k, ...(k === 3 ? { minWidth: 64 } : {}) })}><Num to={n} /></span>
                </div>
              </div>
              {conv && <div className="fn-conv stg" style={cssVars({ "--d": k + 2 })}>{conv[0]} <b>{conv[1]}</b></div>}
            </div>
          ))}
        </div>
      </div>
      <div className="card lt-wrap" style={{ marginTop: 16, paddingTop: 16 }}>
        <table className="lt">
          <thead><tr><th>İlan</th><th className="num">Fiyat</th><th className="num">Gösterim, 30 gün</th><th className="num">İzleyen</th><th className="num">Gidişat</th></tr></thead>
          <tbody>
            {LISTINGS.map(([ini, bg, title, price, views, watchers, trend], k) => (
              <tr key={title} className="stg" style={cssVars({ "--d": k + 4 })}>
                <td><div className="th"><b style={{ background: bg }}>{ini}</b><span>{title}</span></div></td>
                <td className="num">{price}</td><td className="num">{views}</td><td className="num">{watchers}</td>
                <td><Spark data={trend} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function StockLog() {
  return (
    <ul className="log">
      {LOG.map(([kind, time, title, text], k) => (
        <li key={k} className={`${kind} stg`} style={cssVars({ "--d": k })}>
          <time>{time}</time>
          <div className="t"><b>{title}</b><span>{text}</span></div>
        </li>
      ))}
    </ul>
  );
}

export function PanelEbay(p: SetState) {
  return (
    <PlatformSet id="ebay" label="eBay panel bölümleri" tabs={["Genel bakış", "İlanlarım", "Stok ve fiyat", "Siparişler"]} {...p}>
      <Overview />
      <Listings />
      <StockLog />
      <OrderGrid orders={ORDERS} />
    </PlatformSet>
  );
}
