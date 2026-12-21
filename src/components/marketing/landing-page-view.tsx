import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Headphones, Lock, Shield } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { PLATFORMS } from "@/components/landing/platforms";
import { LANDING_PAGES, type LandingPageContent, type MarketplaceKey } from "@/content/landing";
import { BLOG_POSTS } from "@/content/blog";
import { buildBreadcrumbJsonLd, buildFaqJsonLd } from "@/lib/seo";

const platformOf = (key: MarketplaceKey) => PLATFORMS.find((p) => p.key === key)!;

/** Hero'daki maskot: hazır olan platformlar canlı, "yakında" olanlar düşünceli. */
const HERO_ART: Record<MarketplaceKey, { src: string; alt: string }> = {
  ebay: { src: "/brand/ahtapot-gosteriyor.webp", alt: "Ekranı gösteren mor ahtapot maskotu" },
  amazon: { src: "/brand/ahtapot-dusunuyor.webp", alt: "Düşünen mor ahtapot maskotu" },
  etsy: { src: "/brand/ahtapot-laptop.webp", alt: "Dizüstü bilgisayarla çalışan mor ahtapot maskotu" },
  shopify: { src: "/brand/ahtapot-dusunuyor.webp", alt: "Düşünen mor ahtapot maskotu" },
};

/**
 * Pazar yeri açılış sayfası şablonu — içerik src/content/landing/* altındadır.
 * Statik sunucu bileşeni: istemci verisi çekmez, oturum okumaz.
 */
export function LandingPageView({ page }: { page: LandingPageContent }) {
  const plat = platformOf(page.key);
  const soon = plat.soon;
  const others = LANDING_PAGES.filter((p) => p.key !== page.key);
  const posts = page.relatedPosts
    .map((slug) => BLOG_POSTS.find((p) => p.slug === slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const art = HERO_ART[page.key];
  const ctaText = soon ? "Ücretsiz hesap aç" : "7 Gün Ücretsiz Dene";

  return (
    <MarketingShell current={page.path}>
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: page.navLabel, path: page.path },
        ])}
      />
      <JsonLd data={buildFaqJsonLd(page.faq)} />

      <div data-c={plat.c}>
        {/* Hero */}
        <section className="mk-hero">
          <div className="wrap mk-hero-in">
            <div className="mk-hero-copy">
              <nav aria-label="Sayfa yolu" className="mk-crumb">
                <ol>
                  <li><Link href="/">Ana Sayfa</Link></li>
                  <li aria-current="page">{page.navLabel}</li>
                </ol>
              </nav>
              {soon && <p className="mk-soonrow"><span className="soon">Hazırlanıyor</span></p>}
              <h1>{page.h1}</h1>
              <p className="mk-lead">{page.lead}</p>

              <div className="mk-btns">
                <Link className="btn btn-fill" href="/register">
                  {ctaText} <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <Link className="btn btn-line" href="/">Platformu Tanı</Link>
              </div>
              <ul className="mk-trust">
                <li><Lock size={16} aria-hidden="true" /> Kredi kartı gerekmez</li>
                {/* Deneme yalnız çalışan platformlarda geçerli; "yakında" sayfasında vaat edilmez. */}
                {!soon && <li><Shield size={16} aria-hidden="true" /> Mağaza başına 7 gün / 50 ürün</li>}
                <li><Headphones size={16} aria-hidden="true" /> 7/24 canlı destek</li>
              </ul>
              {page.statusNote && <p className="soon-note">{page.statusNote}</p>}
            </div>
            <div className="mk-art">
              <Image src={art.src} width={640} height={640} alt={art.alt} priority sizes="(max-width: 819px) 180px, 340px" />
            </div>
          </div>
        </section>

        {/* İçerik bölümleri */}
        <div className="wrap mk-body">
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
                {section.subsections && (
                  <div className="mk-subs">
                    {section.subsections.map((sub) => (
                      <article key={sub.heading} className="mk-sub">
                        <h3><i aria-hidden="true" />{sub.heading}</h3>
                        <p>{sub.body}</p>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>
          ))}

          {/* SSS */}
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

          {/* İç bağlantılar */}
          <section className="mk-more">
            <h2>Diğer pazar yerleri</h2>
            <ul className="gcards gcards-3">
              {others.map((o) => {
                const op = platformOf(o.key);
                return (
                  <li key={o.path}>
                    <Link className="gcard" href={o.path} data-c={op.c}>
                      <h3><i aria-hidden="true" />{o.navLabel}{op.soon && <span className="soon">Hazırlanıyor</span>}</h3>
                      <span className="gmore">Detaylı bilgi</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          {(posts.length > 0 || page.tool) && (
            <div className="mk-extra">
              {posts.length > 0 && (
                <section>
                  <h2>İlgili rehberler</h2>
                  <ul className="mk-links">
                    {posts.map((p) => (
                      <li key={p.slug}><Link href={`/blog/${p.slug}`}>{p.title}</Link></li>
                    ))}
                  </ul>
                </section>
              )}
              {page.tool && (
                <section>
                  <h2>Ücretsiz araç</h2>
                  <div className="mk-tool">
                    <Link href={page.tool.path}>{page.tool.label}</Link>
                    <p>{page.tool.description}</p>
                  </div>
                </section>
              )}
            </div>
          )}

          <p className="mk-note">
            Tüm özellikleri ve sık sorulan soruları <Link href="/">ana sayfada</Link> bulabilirsin.
          </p>
        </div>

        {/* Kapanış çağrısı */}
        <section className="cta" aria-labelledby="mk-cta-h">
          <div className="wrap cta-in">
            <div>
              <h2 id="mk-cta-h">Motoru çalıştır. Gerisini izle.</h2>
              <p>{soon ? "Hesap açmak ücretsiz; kredi kartı gerekmez." : "Mağazanı bağla; 7 gün, 50 ürün, kredi kartı yok."}</p>
              <Link className="btn btn-white" href="/register">
                {ctaText} <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
            <Image
              src={soon ? "/brand/ahtapot-ana.webp" : "/brand/ahtapot-kutluyor.webp"}
              width={640}
              height={640}
              alt={soon ? "Mor ahtapot maskotu" : "Kutlama yapan mor ahtapot maskotu"}
              sizes="(max-width: 819px) 220px, 340px"
            />
          </div>
        </section>
      </div>
    </MarketingShell>
  );
}
