import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Check } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { MarketingShell, MARKETING_VIEWPORT } from "@/components/marketing/marketing-shell";
import { EbayProfitCalculator } from "@/components/marketing/ebay-profit-calculator";
import { getPost } from "@/content/blog";
import { EBAY_LANDING } from "@/content/landing";
import { EBAY_PROFIT_PAGE as page } from "@/content/tools/ebay-profit";
import { buildBreadcrumbJsonLd, buildFaqJsonLd, buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  path: page.path,
  title: page.metaTitle,
  description: page.metaDescription,
});

export const viewport = MARKETING_VIEWPORT;

export default function Page() {
  const guides = page.guideSlugs
    .map((slug) => getPost(slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <MarketingShell>
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: page.navLabel, path: page.path },
        ])}
      />
      <JsonLd data={buildFaqJsonLd(page.faq)} />

      <header className="mk-hero" data-c="sky">
        <div className="wrap mk-hero-in">
          <div className="mk-hero-copy">
            <nav aria-label="Sayfa yolu" className="mk-crumb">
              <ol>
                <li><Link href="/">Ana Sayfa</Link></li>
                <li aria-current="page">{page.navLabel}</li>
              </ol>
            </nav>
            <h1>{page.h1}</h1>
            <p className="mk-lead">{page.lead}</p>
          </div>
          <div className="mk-art">
            <Image src="/brand/ahtapot-laptop.webp" width={640} height={640} alt="Dizüstü bilgisayarla çalışan mor ahtapot maskotu" priority sizes="(max-width: 819px) 180px, 300px" />
          </div>
        </div>
      </header>

      <section className="wrap" aria-label="Hesaplama aracı">
        <EbayProfitCalculator />
      </section>

      <div className="wrap mk-body" data-c="sky">
        {page.sections.map((section) => (
          <section key={section.heading} className="mk-sec">
            <h2>{section.heading}</h2>
            <div className="mk-prose">
              {section.paragraphs?.map((text) => <p key={text.slice(0, 48)}>{text}</p>)}
              {section.bullets && (
                <ul className="mk-checks">
                  {section.bullets.map((b) => (
                    <li key={b}>
                      <span className="mk-tick"><Check size={14} strokeWidth={3} aria-hidden="true" /></span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        ))}

        <section className="mk-sec">
          <h2>Sık sorulan sorular</h2>
          <div className="faq-list">
            {page.faq.map((item) => (
              <details key={item.q}>
                <summary>
                  <h3>{item.q}</h3>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {guides.length > 0 && (
          <section className="mk-more">
            <h2>İlgili rehberler</h2>
            <ul className="mk-links">
              {guides.map((p) => (
                <li key={p.slug}><Link href={`/blog/${p.slug}`}>{p.title}</Link></li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section className="cta cta-long" aria-labelledby="mk-cta-h">
        <div className="wrap cta-in">
          <div>
            <h2 id="mk-cta-h">Fiyat hesabını her ürün için elle yapmak zorunda değilsin</h2>
            <p>
              Lean Automation, Amazon maliyeti, eBay komisyonu ve hedef kârına göre fiyatı senin için geriye doğru hesaplar; fiyat ve stok değişimini sürekli izler.{" "}
              <Link href={EBAY_LANDING.path} className="cta-link">eBay dropshipping otomasyonu</Link>{" "}
              sayfasında ayrıntıları görebilirsin.
            </p>
            <Link className="btn btn-white" href="/register">
              7 Gün Ücretsiz Dene <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          <Image src="/brand/ahtapot-kutluyor.webp" width={640} height={640} alt="Kutlama yapan mor ahtapot maskotu" sizes="(max-width: 819px) 220px, 340px" />
        </div>
      </section>
    </MarketingShell>
  );
}
