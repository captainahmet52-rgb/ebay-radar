"use client";

import { Children, createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cssVars, roveTarget } from "./roving";

// ─── Sayaç ────────────────────────────────────────────────────────────────────
// İlk render ve JS'siz görünüm HER ZAMAN nihai değeri gösterir; sayma yalnız pano canlandığında
// (görünür + aktif sekme) 0'dan başlayan bir eklentidir. Hareket azaltmada da çalışır (vestibüler değil).
const PaneActive = createContext(false);
const COUNT_MS = 1300;

export const fmt = (n: number, d = 0) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });

export function Num({ to, dec = 0 }: { to: number; dec?: number }) {
  const on = useContext(PaneActive);
  const [v, setV] = useState(to);
  useEffect(() => {
    if (!on) return;
    const t0 = performance.now();
    let raf = 0;
    const f = (t: number) => {
      const k = Math.min(1, (t - t0) / COUNT_MS);
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(f);
    };
    setV(0);
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [on, to]);
  return <>{fmt(v, dec)}</>;
}

// ─── Platform kümesi: kendi sekmeleri + panelleri ─────────────────────────────
interface SetProps {
  id: string;
  label: string;
  tabs: string[];
  tab: number;
  onTab: (i: number) => void;
  /** Bu platform şu an görünen mi? */
  active: boolean;
  /** Pencere ilk kez görüldü mü? */
  live: boolean;
  children: ReactNode;
}

export function PlatformSet({ id, label, tabs, tab, onTab, active, live, children }: SetProps) {
  const btns = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (i: number) => {
    onTab(i);
    btns.current[i]?.focus();
  };
  return (
    <div className={`pset${active ? " active" : ""}`} id={`ps-${id}`}>
      <div className="tabs" role="tablist" aria-label={label}>
        {tabs.map((t, i) => (
          <button
            key={t}
            ref={(el) => {
              btns.current[i] = el;
            }}
            type="button"
            className="tab"
            role="tab"
            id={`t-${id}-${i}`}
            aria-selected={tab === i}
            aria-controls={`p-${id}-${i}`}
            tabIndex={tab === i ? 0 : -1}
            onClick={() => onTab(i)}
            onKeyDown={(e) => {
              const n = roveTarget(e.key, i, tabs.length, true);
              if (n === null) return;
              e.preventDefault();
              go(n);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="panes">
        {Children.toArray(children).map((c, i) => (
          <PaneActive.Provider key={i} value={live && active && tab === i}>
            <div
              className={`pane${tab === i ? " active" : ""}`}
              role="tabpanel"
              id={`p-${id}-${i}`}
              aria-labelledby={`t-${id}-${i}`}
              tabIndex={0}
            >
              {c}
            </div>
          </PaneActive.Provider>
        ))}
      </div>
    </div>
  );
}

// ─── Ortak parçalar ───────────────────────────────────────────────────────────
export function Checks({ items, start = 0 }: { items: string[]; start?: number }) {
  return (
    <ul className="check">
      {items.map((t, i) => (
        <li key={t} className="stg" style={cssVars({ "--d": start + i })}>
          <span className="tick">
            <svg viewBox="0 0 12 12" aria-hidden="true" style={cssVars({ "--d": start + i })}>
              <path d="M2 6.5l2.6 2.6L10 3.5" />
            </svg>
          </span>
          {t}
        </li>
      ))}
    </ul>
  );
}

export interface OrderData {
  id: string;
  when: string;
  name: string;
  item: string;
  amt: string;
  badge: [cls: "b-ok" | "b-go" | "b-wait", text: string];
  labels: string[];
  /** Tamamlanmış adım sayısı (etiketlerde) */
  done: number;
  /** Dolu çubuk sayısı; verilmezse `done` */
  bars?: number;
  /** `done` sırasındaki etiket "şu an" vurgulu mu? */
  now?: boolean;
}

export function OrderGrid({ orders, start = 0, className = "" }: { orders: OrderData[]; start?: number; className?: string }) {
  return (
    <div className={`ords ${className}`}>
      {orders.map((o, k) => (
        <article key={o.id} className="ord stg" style={cssVars({ "--d": start + k })}>
          <div className="ord-top"><span>{o.id}</span><span>{o.when}</span></div>
          <div>
            <div className="ord-name">{o.name}</div>
            <div className="ord-item">{o.item}</div>
          </div>
          <div className="ord-amt">{o.amt}</div>
          <span className={`badge ${o.badge[0]}`}>{o.badge[1]}</span>
          <div>
            <div className="prog" aria-hidden="true">
              {o.labels.map((_, j) => (
                <i key={j} className={j < (o.bars ?? o.done) ? "d" : undefined} style={cssVars({ "--d": j })} />
              ))}
            </div>
            <div className="prog-l" style={{ marginTop: 8 }}>
              {o.labels.map((l, j) => (
                <span key={l} className={j < o.done ? "d" : o.now && j === o.done ? "now" : undefined}>{l}</span>
              ))}
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

export function Spark({ data }: { data: number[] }) {
  const mx = Math.max(...data);
  const mn = Math.min(...data);
  const pts = data
    .map((y, k) => `${(2 + k * (80 / (data.length - 1))).toFixed(1)},${(23 - ((y - mn) / (mx - mn || 1)) * 20).toFixed(1)}`)
    .join(" ");
  return (
    <svg className="spark" viewBox="0 0 84 26" aria-hidden="true">
      <polyline pathLength={1} points={pts} />
    </svg>
  );
}

/** Dolum çubuğu: genişlik `.live` sınıfı gelince --w değerine açılır. */
export function Meter({ w, d = 0, color }: { w: string; d?: number; color?: string }) {
  return (
    <div className="meter">
      <span className="fill" style={cssVars({ "--w": w, "--d": d, ...(color ? { background: color } : {}) })} />
    </div>
  );
}
