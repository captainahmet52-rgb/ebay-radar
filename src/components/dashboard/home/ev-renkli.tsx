"use client";

import Link from "next/link";
import { AltBolum, Foto } from "./parcalar";
import { money, monthLine, profit30, Say, shortName, waitingLine, type EvProps } from "./veri";

export function EvRenkli({ stats, home, greeting }: EvProps) {
  const { uploads, bestSeller, showcase, pendingOrders } = home;
  const days = stats.dailyProfit.slice(-14);
  const max = Math.max(1, ...days.map((d) => d.profit));
  const first = pendingOrders[0];
  return (
    <div className="ln-rk">
      <h1 className="ln-rk-selam">{greeting} kaptan</h1>
      <div className="ln-rk-blok">
        <section className="ln-rk-b ln-rk-kar">
          <h2>Son 30 günün kârı</h2>
          <p className="ln-rk-bg"><Say value={profit30(stats)} /></p>
          <p>{monthLine(stats)} {waitingLine(stats)}</p>
          <Foto src="/brand/ahtapot-kutluyor.webp" alt="Sevinen ahtapot" className="ln-rk-oc" />
          <div className="ln-rk-sut" aria-hidden="true">
            {days.map((d, i) => (
              <i key={d.date} title={`${d.date}: ${money(d.profit)}`} style={{ height: `${Math.max(6, (d.profit / max) * 100)}%`, animationDelay: `${i * 25}ms` }} />
            ))}
          </div>
        </section>

        <section className="ln-rk-b ln-rk-sip">
          <h2>{stats.pendingOrders > 0 ? `${stats.pendingOrders} sipariş seni bekliyor` : "Bekleyen sipariş yok"}</h2>
          <div className="ln-rk-deste">
            {pendingOrders.length > 2 && <span className="ln-rk-arka2" aria-hidden="true" />}
            {pendingOrders.length > 1 && <span className="ln-rk-arka1" aria-hidden="true" />}
            <div className="ln-rk-kt">
              {first ? (
                <>
                  <Foto src={first.image} />
                  <h3 title={first.title}>{shortName(first.title)}</h3>
                  <div>
                    {first.netProfit != null && <p className="ln-rk-kalan">Sana kalan<b>{money(first.netProfit, first.currency)}</b></p>}
                    <Link href="/dashboard/orders">Siparişlere git</Link>
                  </div>
                </>
              ) : (
                <>
                  <h3>Bugünlük iş bitti</h3>
                  <div><Link href="/dashboard/orders">Siparişlere git</Link></div>
                </>
              )}
            </div>
          </div>
        </section>

        <section className="ln-rk-b ln-rk-yuk">
          <h2>Bugünkü yükleme</h2>
          <p className="ln-rk-r">{uploads.done}{uploads.limit != null && <small>/{uploads.limit}</small>}</p>
          {showcase.slice(1, 3).map((p, i) => <Foto key={p.id} src={p.image} className={`ln-rk-foto${i}`} />)}
          {uploads.limit ? (
            <span className="ln-rk-cubuk" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(uploads.done / uploads.limit, 1)})` }} /></span>
          ) : null}
        </section>

        <section className="ln-rk-b ln-rk-cok">
          <h2>En çok satan</h2>
          {bestSeller ? (
            <>
              <h3 title={bestSeller.title}>{shortName(bestSeller.title)}</h3>
              <Foto src={bestSeller.image} />
              <p className="ln-rk-r">{bestSeller.sold30}<small>satış, 30 günde</small></p>
            </>
          ) : (
            <p>Son 30 günde satış yok.</p>
          )}
        </section>

        <section className="ln-rk-b ln-rk-ilan">
          <h2>Açık ilan</h2>
          <p className="ln-rk-r"><Say value={stats.activeListings} format={(n) => Math.round(n).toLocaleString("tr-TR")} /></p>
          <Link href="/dashboard/listings">İlanlara git</Link>
          <svg viewBox="0 0 800 96" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 40q50-34 100 0t100 0 100 0 100 0 100 0 100 0 100 0 100 0V96H0z" />
            <path d="M0 62q50-26 100 0t100 0 100 0 100 0 100 0 100 0 100 0 100 0V96H0z" />
          </svg>
        </section>
      </div>
      <AltBolum stats={stats} />
    </div>
  );
}
