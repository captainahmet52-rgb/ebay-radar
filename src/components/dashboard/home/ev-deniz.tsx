"use client";

import Link from "next/link";
import { AltBolum, Foto, Siparisler } from "./parcalar";
import { money, monthLine, profit30, Say, shortName, waitingLine, type EvProps, type Stats } from "./veri";

/** 3 günlük ortalamalardan yumuşak kâr çizgisi. */
function Cizgi({ days }: { days: Stats["dailyProfit"] }) {
  const avg: number[] = [];
  for (let i = 0; i + 3 <= days.length; i += 3) avg.push((days[i].profit + days[i + 1].profit + days[i + 2].profit) / 3);
  const max = Math.max(...avg);
  if (avg.length < 2 || !(max > 0)) return <div className="ln-dz-cz" />;
  const pts = avg.map((v, i) => [8 + i * (446 / (avg.length - 1)), 100 - (Math.max(v, 0) / max) * 80]);
  let d = `M${pts[0]}`;
  for (let i = 1; i < pts.length; i++) {
    const c = (pts[i - 1][0] + pts[i][0]) / 2;
    d += `C${c},${pts[i - 1][1]} ${c},${pts[i][1]} ${pts[i]}`;
  }
  const [x, y] = pts[pts.length - 1];
  return (
    <svg className="ln-dz-cz" viewBox="0 0 470 110" aria-hidden="true">
      <path className="ln-dz-al" d={`${d}L${x},110L8,110Z`} />
      <path className="ln-dz-yol" d={d} />
      <circle cx={x} cy={y} r="8" />
    </svg>
  );
}

export function EvDeniz({ stats, home, greeting }: EvProps) {
  const { uploads, bestSeller, showcase } = home;
  const month = monthLine(stats);
  const dolu = uploads.limit ? Math.min(uploads.done / uploads.limit, 1) : 0;
  return (
    <div className="ln-dz">
      <div className="ln-dz-isin" aria-hidden="true" />
      <section className="ln-dz-sah">
        <div>
          <h1>{greeting} kaptan, son 30 günde</h1>
          <p className="ln-dz-bg"><Say value={profit30(stats)} /></p>
          <p>net kâr. {month} {waitingLine(stats)}</p>
          <Cizgi days={stats.dailyProfit} />
          <Link href="/dashboard/orders" className="ln-dz-tus">
            {stats.pendingOrders > 0 ? "Bekleyen siparişlere bak" : "Siparişlere bak"}
          </Link>
        </div>
        <div className="ln-dz-yor">
          <Foto src="/brand/ahtapot-ana.webp" alt="Kaptan ahtapot" className="ln-dz-oc" />
          {showcase.map((p, i) => (
            <Link key={p.id} href="/dashboard/listings" className={`ln-dz-bal ln-dz-b${i}`} title={p.title} aria-label={`${shortName(p.title)}, ilanlara git`}>
              <Foto src={p.image} />
              {p.price != null && <span>{money(p.price, p.currency)}</span>}
            </Link>
          ))}
        </div>
      </section>
      <div className="ln-dz-uclu">
        <section className="ln-dz-cam">
          <h2>{stats.pendingOrders > 0 ? `${stats.pendingOrders} sipariş seni bekliyor` : "Bekleyen siparişler"}</h2>
          <Siparisler orders={home.pendingOrders} />
        </section>
        <section className="ln-dz-cam ln-dz-yuk">
          <h2>Bugünkü yükleme</h2>
          <div>
            <span className="ln-dz-su" aria-hidden="true"><i style={{ transform: `translateY(${(1 - dolu) * 100}%)` }} /></span>
            <p>
              <b>{uploads.done}{uploads.limit != null && <small> / {uploads.limit}</small>}</b>
              ürün bugün eklendi
            </p>
          </div>
        </section>
        <section className="ln-dz-cam ln-dz-cok">
          <h2>En çok satan</h2>
          {bestSeller ? (
            <>
              <strong title={bestSeller.title}>{shortName(bestSeller.title)}</strong>
              <Foto src={bestSeller.image} />
              <p><b>{bestSeller.sold30}</b>satış, 30 günde</p>
            </>
          ) : (
            <p>Son 30 günde satış yok.</p>
          )}
        </section>
      </div>
      <AltBolum stats={stats} />
    </div>
  );
}
