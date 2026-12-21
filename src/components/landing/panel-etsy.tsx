"use client";

import { OrderGrid, PlatformSet, type OrderData } from "./panel-parts";
import type { SetState } from "./panel-ebay";
import { cssVars } from "./roving";

const QUEUE: [initial: string, bg: string, title: string, badge: [string, string], progress?: string][] = [
  ["S", "#F2B705", "Seramik kupa, mat bej, 350 ml", ["b-ok", "Yayında"]],
  ["A", "#A57BF0", "Ahşap kitap ayracı, 2'li", ["b-ok", "Yayında"]],
  ["M", "#2A9DF4", "Mum kavanozu seti, 3 parça", ["b-go", "Yükleniyor"], "64%"],
  ["M", "#2FBF8F", "Makrome duvar süsü, bej", ["b-wait", "Bekliyor"]],
  ["S", "#F7D45E", "El yapımı sabun seti, lavanta", ["b-wait", "Bekliyor"]],
];

const ORDERS: OrderData[] = [
  { id: "Sipariş 3412908766", when: "Bugün 07:40", name: "E*** A.", item: "Seramik kupa, mat bej, 350 ml", amt: "27,50 $", badge: ["b-ok", "Takip yüklendi"], labels: ["Sipariş geldi", "Tedarikçiye iletildi", "Kargo etiketi hazır", "Takip yüklendi"], done: 4 },
  { id: "Sipariş 3412911204", when: "Dün 22:15", name: "H*** C.", item: "Mum kavanozu seti, 3 parça", amt: "34,00 $", badge: ["b-go", "Kargo etiketi hazır"], labels: ["Sipariş geldi", "Tedarikçiye iletildi", "Kargo etiketi hazır", "Takip bekleniyor"], done: 3, now: true },
  { id: "Sipariş 3412915530", when: "Az önce", name: "P*** N.", item: "Makrome duvar süsü, bej", amt: "41,00 $", badge: ["b-wait", "Panelde toplandı"], labels: ["Sipariş geldi", "Tedarikçiye iletilecek", "Kargo etiketi hazır", "Takip yüklendi"], done: 1, now: true },
];

/** Seramik kupa çizimi: orijinal ve sahneler aynı sembolü kullanır, yalnız ortam değişir. */
function MugDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <defs>
        <symbol id="mug" viewBox="0 0 60 60">
          <ellipse cx="28" cy="53" rx="17" ry="3" fill="#1B1340" opacity=".18" />
          <path d="M12 16h32v24a12 12 0 0 1-12 12h-8A12 12 0 0 1 12 40z" fill="#E9D9C2" />
          <path d="M44 22h3a7 7 0 0 1 0 15h-3" fill="none" stroke="#E9D9C2" strokeWidth="4.5" strokeLinecap="round" />
          <ellipse cx="28" cy="16" rx="16" ry="4" fill="#B99A78" />
          <path d="M17 24v14" stroke="#fff" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round" />
        </symbol>
      </defs>
    </svg>
  );
}

function PhotoToProduct() {
  return (
    <div className="card">
      <div className="ph">
        <div>
          <div className="ph-orig stg" style={cssVars({ "--d": 0 })}>
            <svg viewBox="0 0 120 120" role="img" aria-label="Seramik kupanın orijinal fotoğrafı"><rect width="120" height="120" fill="#CFC8BD" /><rect y="80" width="120" height="40" fill="#BDB5A8" /><use href="#mug" x="26" y="30" width="68" height="68" /></svg>
          </div>
          <p className="cap">Yüklediğin fotoğraf</p>
        </div>
        <div>
          <div className="scenes">
            <div className="scene stg" style={cssVars({ "--d": 2 })}><svg viewBox="0 0 120 120" role="img" aria-label="Kupa ahşap masada"><rect width="120" height="120" fill="#F3E7D4" /><rect y="78" width="120" height="42" fill="#B98B5E" /><path d="M96 78c-2-16 6-26 14-30-1 14-4 24-14 30z" fill="#5E9C6E" /><use href="#mug" x="26" y="30" width="68" height="68" /></svg></div>
            <div className="scene stg" style={cssVars({ "--d": 3 })}><svg viewBox="0 0 120 120" role="img" aria-label="Kupa pencere kenarında"><rect width="120" height="120" fill="#EAF2FB" /><rect x="12" y="10" width="96" height="56" rx="4" fill="#CFE3F7" /><path d="M60 10v56M12 38h96" stroke="#fff" strokeWidth="3" /><rect y="82" width="120" height="38" fill="#E6D8C6" /><rect x="8" y="66" width="30" height="16" rx="3" fill="#C97B5A" /><path d="M23 66c-8-8-6-16 0-20 6 4 8 12 0 20z" fill="#5E9C6E" /><use href="#mug" x="40" y="30" width="68" height="68" /></svg></div>
            <div className="scene stg" style={cssVars({ "--d": 4 })}><svg viewBox="0 0 120 120" role="img" aria-label="Kupa mutfak rafında"><rect width="120" height="120" fill="#DDE9E4" /><rect x="10" y="22" width="22" height="34" rx="4" fill="#A9C4BA" /><rect x="38" y="30" width="18" height="26" rx="4" fill="#C9DAD2" /><rect y="86" width="120" height="34" fill="#8C6F52" /><use href="#mug" x="30" y="30" width="68" height="68" /></svg></div>
          </div>
          <p className="cap">Üretilen sahneler: ürün aynı kalır, yalnız ortam değişir</p>
        </div>
      </div>
      <div className="sep" />
      <div className="gen stg" style={cssVars({ "--d": 6 })}>
        <h4>Hazırlanan başlık ve açıklama</h4>
        <div className="gen-t">El yapımı seramik kupa, 350 ml, mat bej</div>
        <p className="gen-d">Mat sırlı seramik kupa. Sabah kahvesi ve çay için 350 ml hacimli, elde tutması rahat saplı.</p>
      </div>
    </div>
  );
}

function Queue() {
  return (
    <div className="card">
      <div className="q-head">
        <span className="vds"><i />Eklenti VDS&apos;te çalışıyor</span>
        <span className="hint" style={{ margin: 0 }}>Bilgisayarın kapalı olsa da sıra devam eder.</span>
      </div>
      <ul className="queue">
        {QUEUE.map(([ini, bg, title, badge, prog], k) => (
          <li key={title} className="stg" style={cssVars({ "--d": k })}>
            <b style={{ background: bg }}>{ini}</b>
            <span className="q-t">
              {title}
              {prog && <span className="qbar"><span className="fill" style={cssVars({ "--w": prog, "--d": 3 })} /></span>}
            </span>
            <span className={`badge ${badge[0]}`}>{badge[1]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PanelEtsy(p: SetState) {
  return (
    <>
      <MugDefs />
      <PlatformSet id="etsy" label="Etsy panel bölümleri" tabs={["Fotoğraftan ürün", "Yükleme sırası", "Siparişler"]} {...p}>
        <PhotoToProduct />
        <Queue />
        <OrderGrid orders={ORDERS} />
      </PlatformSet>
    </>
  );
}

