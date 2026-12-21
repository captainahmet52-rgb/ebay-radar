import Image from "next/image";
import Link from "next/link";
import { LANDING_PAGES } from "@/content/landing";
import { EBAY_PROFIT_PAGE } from "@/content/tools/ebay-profit";
import { LEGAL } from "@/lib/site";

export function Cta() {
  return (
    <section className="cta" id="cta" aria-labelledby="c-h">
      <div className="wrap cta-in">
        <div>
          <h2 id="c-h">İlk ilanların bu akşam yayında olsun</h2>
          <p>Mağazanı bağla, platformunu seç. Gerisini sistem yapar.</p>
          <div className="cta-row">
            <Link className="btn btn-white" href="/register">Ücretsiz başla</Link>
            <Link className="cta-link" href="/fiyatlar">Fiyatları gör</Link>
          </div>
          <p className="cta-fine">7 gün, mağaza başına 50 ürün, kredi kartı yok.</p>
        </div>
        <Image src="/brand/ahtapot-kutluyor.webp" width={639} height={639} alt="Kutlama yapan mor ahtapot maskotu" sizes="(max-width: 819px) 220px, 340px" />
      </div>
    </section>
  );
}

/** Alt bilgi: ana sayfa ve tüm herkese açık alt sayfalar (MarketingShell) kullanır. */
export function LandingFooter() {
  return (
    <footer>
      <div className="wrap foot">
        <Link className="logo" href="/">
          <Image src="/brand/ahtapot-mark-128.png" width={28} height={28} alt="" />
          Lean Automation
        </Link>
        <nav className="foot-links" aria-label="Alt bilgi">
          {LANDING_PAGES.map((p) => <Link key={p.path} href={p.path}>{p.navLabel}</Link>)}
          <Link href={EBAY_PROFIT_PAGE.path}>{EBAY_PROFIT_PAGE.navLabel}</Link>
          <Link href="/fiyatlar">Fiyatlar</Link>
          <Link href="/blog">Blog</Link>
        </nav>
        <div className="foot-meta">
          <Link href="/privacy">Gizlilik</Link>
          <Link href="/terms">Kullanım Şartları</Link>
          <a href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>
          <span>© {new Date().getFullYear()} Lean Automation</span>
        </div>
      </div>
    </footer>
  );
}
