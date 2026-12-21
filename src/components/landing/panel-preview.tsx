"use client";

import { useEffect, useRef, useState } from "react";
import { PlatformPills } from "./platform-pills";
import { PLATFORMS } from "./platforms";
import { PanelEbay } from "./panel-ebay";
import { PanelAmazon } from "./panel-amazon";
import { PanelEtsy } from "./panel-etsy";
import { PanelShopify } from "./panel-shopify";

const SIDE_ICONS = [
  <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  <path key="l" d="M4 7h16M4 12h16M4 17h10" />,
  <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  <><path d="M3 7l9-4 9 4-9 4z" /><path d="M3 7v10l9 4 9-4V7" /></>,
];

/**
 * "Her platformun kendi paneli": platform seçici + pencere içinde sekmeli panel önizlemesi.
 * Pencere ilk kez görününce bir kez canlanır (sayılar ve dolumlar). Tüm veriler örnektir.
 */
export function PanelPreview() {
  const [plat, setPlat] = useState(0);
  const [tabs, setTabs] = useState([0, 0, 0, 0]);
  const [live, setLive] = useState(false);
  const win = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = win.current;
    if (!el) return;
    const io = new IntersectionObserver((es, ob) => {
      if (!es[0].isIntersecting) return;
      setLive(true);
      ob.disconnect();
    }, { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const props = (i: number) => ({
    active: plat === i,
    live,
    tab: tabs[i],
    onTab: (t: number) => setTabs((s) => s.map((x, k) => (k === i ? t : x))),
  });
  const { name, soon } = PLATFORMS[plat];

  return (
    <>
      <PlatformPills label="Panel için platform seç" value={plat} onPick={setPlat} className="plat plat-panel" />
      {soon && (
        <p className="soon-note" role="status">
          {name} paneli hazırlanıyor, yakında. Aşağıdaki ekran tasarım örneğidir; henüz kullanılamaz.
        </p>
      )}
      <div className={`win${live ? " live" : ""}`} ref={win}>
        <div className="win-bar">
          <div className="dots" aria-hidden="true"><i /><i /><i /></div>
          <span className="win-title">{name} mağazan: demo-store</span>
          <span className="win-state"><i /><span>{soon ? "Hazırlanıyor, örnek veri" : "Örnek veri"}</span></span>
        </div>
        <div className="win-body">
          <div className="side" aria-hidden="true">
            {SIDE_ICONS.map((icon, k) => (
              <span key={k} className={k === 0 ? "act" : undefined}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
              </span>
            ))}
          </div>
          <div className="main">
            <div className="sets">
              <PanelEbay {...props(0)} />
              <PanelAmazon {...props(1)} />
              <PanelEtsy {...props(2)} />
              <PanelShopify {...props(3)} />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
