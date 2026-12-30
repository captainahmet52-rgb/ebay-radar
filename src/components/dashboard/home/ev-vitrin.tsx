"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { AltBolum, Foto, Siparisler } from "./parcalar";
import { money, monthLine, profit30, reducedMotion, Say, shortName, waitingLine, type EvProps } from "./veri";

const RENK = ["#FFC93C", "#8FE9CC", "#C3A6FF", "#FF9C86", "#8CCBFF", "#FFB3D1"];

export function EvVitrin({ stats, home, greeting }: EvProps) {
  const { uploads, showcase, pendingOrders } = home;
  const n = showcase.length;
  const [at, setAt] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [held, setHeld] = useState(false);
  const x0 = useRef<number | null>(null);
  const cur = n ? showcase[at % n] : null;
  const go = (k: number) => setAt((i) => (i + k + n) % n);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--vz-live", RENK[n ? at % n % RENK.length : 0]);
    return () => { root.style.removeProperty("--vz-live"); };
  }, [at, n]);

  useEffect(() => {
    if (n < 2 || stopped || held || reducedMotion()) return;
    const id = window.setInterval(() => { if (!document.hidden) setAt((i) => (i + 1) % n); }, 5200);
    return () => window.clearInterval(id);
  }, [n, stopped, held, at]);

  const max = Math.max(1, ...stats.dailyProfit.map((d) => d.profit));
  return (
    <div className="ln-vt">
      <h1 className="ln-vt-selam">{greeting} kaptan</h1>
      <section
        className="ln-vt-shn"
        aria-roledescription="atlı karınca"
        aria-label="Vitrindeki ürünlerin"
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
        onKeyDown={(e) => { if (n > 1 && e.key === "ArrowRight") go(1); if (n > 1 && e.key === "ArrowLeft") go(-1); }}
        onPointerDown={(e) => { x0.current = e.clientX; }}
        onPointerUp={(e) => {
          const d = x0.current == null ? 0 : e.clientX - x0.current;
          x0.current = null;
          if (n > 1 && Math.abs(d) > 45) go(d < 0 ? 1 : -1);
        }}
      >
        <p key={cur?.id} className="ln-vt-dev" aria-hidden="true">{cur ? shortName(cur.title).split(" ").slice(0, 2).join(" ") : "Vitrin"}</p>
        <div className="ln-vt-pod" aria-hidden="true" />
        {cur ? showcase.map((p, i) => {
          let k = (i - (at % n) + n) % n;
          if (k > n / 2) k -= n;
          const b = Math.abs(k);
          return (
            <div key={p.id} className={`ln-vt-ur${b ? "" : " ln-vt-on"}`} aria-hidden={b ? true : undefined}
              style={{ transform: `translate(${k * 80}%, ${b ? -110 : 0}px) scale(${b ? (b > 1 ? 0.2 : 0.34) : 1}) rotate(${k * 7}deg)`, opacity: b > 1 ? 0 : 1, zIndex: 3 - Math.min(b, 2) }}>
              <Foto src={p.image} alt={b ? "" : p.title} />
            </div>
          );
        }) : (
          <div className="ln-vt-ur ln-vt-on"><Foto src="/brand/ahtapot-gosteriyor.webp" alt="Ahtapot" /></div>
        )}
        {cur ? (
          <>
            <div className="ln-vt-bil" aria-live={stopped ? "polite" : "off"}>
              <h2 title={cur.title}>{shortName(cur.title)}</h2>
              {cur.profit != null && <><b>{money(cur.profit, cur.currency)}</b><p>her satışta sana kalan</p></>}
            </div>
            <dl className="ln-vt-sag">
              {cur.price != null && <div><dd>{money(cur.price, cur.currency)}</dd><dt>eBay fiyatı</dt></div>}
              <div><dd>{cur.sold30}</dd><dt>satış, 30 günde</dt></div>
              {cur.views30 != null && <div><dd>{cur.views30.toLocaleString("tr-TR")}</dd><dt>görüntülenme</dt></div>}
            </dl>
          </>
        ) : (
          <div className="ln-vt-bil"><h2>Vitrinin boş</h2><p>Açık ilanların burada döner.</p></div>
        )}
        {n > 1 && (
          <>
            <button type="button" className="ln-vt-ok ln-vt-sol" onClick={() => go(-1)} aria-label="Önceki ürün"><ChevronLeft aria-hidden="true" /></button>
            <button type="button" className="ln-vt-ok ln-vt-sg" onClick={() => go(1)} aria-label="Sonraki ürün"><ChevronRight aria-hidden="true" /></button>
            <button type="button" className="ln-vt-dur" onClick={() => setStopped((s) => !s)} aria-label={stopped ? "Döndürmeyi başlat" : "Döndürmeyi durdur"}>
              {stopped ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            </button>
          </>
        )}
      </section>

      <div className="ln-vt-sac">
        <section>
          <h2>Son 30 günün kârı</h2>
          <p className="ln-vt-bg"><Say value={profit30(stats)} /></p>
          <p>{monthLine(stats)} {waitingLine(stats)}</p>
          <div className="ln-vt-mini" aria-hidden="true">
            {stats.dailyProfit.slice(-20).map((d) => <i key={d.date} style={{ height: `${Math.max(8, (d.profit / max) * 100)}%` }} />)}
          </div>
        </section>
        <section>
          <h2>{stats.pendingOrders > 0 ? `${stats.pendingOrders} sipariş seni bekliyor` : "Bekleyen siparişler"}</h2>
          <Siparisler orders={pendingOrders} />
        </section>
        <section>
          <h2>Bugünkü yükleme</h2>
          <div className="ln-vt-yk">
            <Foto src="/brand/ahtapot-laptop.webp" />
            <p><b>{uploads.done}{uploads.limit != null && ` / ${uploads.limit}`}</b>ürün bugün eklendi</p>
          </div>
        </section>
      </div>
      <AltBolum stats={stats} />
    </div>
  );
}
