import Link from "next/link";
import { ArrowRight, CheckCircle2, ChevronDown, Headphones, Info, Lock, Shield } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { LANDING_PAGES, type LandingPageContent } from "@/content/landing";
import { BLOG_POSTS } from "@/content/blog";
import { buildBreadcrumbJsonLd, buildFaqJsonLd } from "@/lib/seo";

/**
 * Pazar yeri açılış sayfası şablonu — içerik src/content/landing/* altındadır.
 * Statik sunucu bileşeni: istemci verisi çekmez, oturum okumaz.
 */
export function LandingPageView({ page }: { page: LandingPageContent }) {
  const others = LANDING_PAGES.filter((p) => p.key !== page.key);
  const posts = page.relatedPosts
    .map((slug) => BLOG_POSTS.find((p) => p.slug === slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <div className="min-h-screen text-white overflow-x-hidden" style={{ background: "#050508" }}>
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: page.navLabel, path: page.path },
        ])}
      />
      <JsonLd data={buildFaqJsonLd(page.faq)} />

      {/* Arka plan: ana sayfadaki mor ışık */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden>
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[110vw] h-[75vh]"
          style={{ background: "radial-gradient(ellipse at top, rgba(88,28,220,0.35) 0%, rgba(60,20,180,0.1) 45%, transparent 72%)" }}
        />
        <div
          className="absolute bottom-0 right-0 w-[45vw] h-[40vh]"
          style={{ background: "radial-gradient(ellipse at bottom right, rgba(124,58,237,0.1), transparent 70%)" }}
        />
      </div>

      <SiteHeader />

      <main className="relative z-10">
        {/* ══ Hero ══ */}
        <section className="max-w-3xl mx-auto px-6 pt-12 md:pt-16 pb-10">
          <nav aria-label="Sayfa yolu" className="text-xs text-slate-500">
            <ol className="flex items-center gap-2">
              <li>
                <Link href="/" className="hover:text-white transition-colors">Ana Sayfa</Link>
              </li>
              <li aria-hidden>/</li>
              <li className="text-slate-400" aria-current="page">{page.navLabel}</li>
            </ol>
          </nav>

          <h1
            className="font-display display-wide font-extrabold leading-[1.08] break-words text-[clamp(1.9rem,6.4vw,3rem)] mt-6"
            style={{ textWrap: "balance" }}
          >
            {page.h1}
          </h1>
          <p className="text-slate-300 text-base md:text-lg leading-relaxed mt-6 max-w-[62ch]">{page.lead}</p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/register"
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-bold text-white text-[15px] transition-transform hover:scale-[1.03]"
              style={{ background: "#7c3aed", boxShadow: "0 14px 40px rgba(124,58,237,0.45)" }}
            >
              7 Gün Ücretsiz Dene <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl font-semibold text-slate-200 transition-colors hover:text-white"
              style={{ border: "1px solid rgba(255,255,255,0.14)" }}
            >
              Platformu Tanı
            </Link>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-400">
            <span className="flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-emerald-400" /> Kredi kartı gerekmez</span>
            <span className="flex items-center gap-1.5"><Shield className="h-3.5 w-3.5 text-emerald-400" /> Mağaza başına 7 gün / 50 ürün</span>
            <span className="flex items-center gap-1.5"><Headphones className="h-3.5 w-3.5 text-emerald-400" /> 7/24 canlı destek</span>
          </div>

          {page.statusNote && (
            <div
              className="mt-8 flex items-start gap-3 rounded-2xl px-5 py-4 text-sm text-slate-300 leading-relaxed"
              style={{ background: `${page.accent}10`, border: `1px solid ${page.accent}33` }}
            >
              <Info className="h-4 w-4 mt-0.5 flex-shrink-0" style={{ color: page.accent }} />
              <p>{page.statusNote}</p>
            </div>
          )}
        </section>

        {/* ══ İçerik bölümleri ══ */}
        {page.sections.map((section) => (
          <section key={section.heading} className="max-w-3xl mx-auto px-6 py-8">
            <h2 className="font-display display-wide text-2xl md:text-[1.9rem] font-extrabold leading-tight" style={{ textWrap: "balance" }}>
              {section.heading}
            </h2>
            {section.paragraphs?.map((text) => (
              <p key={text.slice(0, 48)} className="text-slate-300 text-[16px] md:text-[17px] leading-[1.75] mt-4 max-w-[70ch]">
                {text}
              </p>
            ))}
            {section.bullets && (
              <ul className="mt-5 space-y-2.5 max-w-[70ch]">
                {section.bullets.map((b) => (
                  <li key={b} className="flex items-start gap-3 text-slate-300 text-[15px] leading-relaxed">
                    <CheckCircle2 className="h-4 w-4 mt-1 flex-shrink-0" style={{ color: page.accent }} />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
            {section.subsections && (
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {section.subsections.map((sub) => (
                  <article
                    key={sub.heading}
                    className="rounded-2xl p-5"
                    style={{
                      background: "linear-gradient(180deg, rgba(15,14,24,0.9), rgba(7,7,12,0.95))",
                      border: `1px solid ${page.accent}30`,
                    }}
                  >
                    <h3 className="text-white font-bold text-base">{sub.heading}</h3>
                    <p className="text-slate-400 text-sm leading-relaxed mt-2">{sub.body}</p>
                  </article>
                ))}
              </div>
            )}
          </section>
        ))}

        {/* ══ SSS ══ */}
        <section className="max-w-3xl mx-auto px-6 py-10">
          <h2 className="font-display display-wide text-2xl md:text-[1.9rem] font-extrabold leading-tight mb-6">
            Sık sorulan sorular
          </h2>
          <div className="space-y-3">
            {page.faq.map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl px-5 py-4 [&_summary::-webkit-details-marker]:hidden"
                style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}
              >
                <summary className="flex items-center justify-between cursor-pointer list-none">
                  <h3 className="text-white font-semibold text-base">{item.q}</h3>
                  <ChevronDown className="h-5 w-5 text-slate-400 transition-transform duration-200 group-open:rotate-180 flex-shrink-0 ml-4" />
                </summary>
                <p className="text-slate-400 text-sm leading-relaxed mt-3">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ══ Kapanış CTA ══ */}
        <section className="max-w-3xl mx-auto px-6 py-8">
          <div
            className="rounded-3xl py-12 px-8 text-center"
            style={{
              background: "radial-gradient(circle at 50% 0%, rgba(124,58,237,0.28), rgba(8,7,14,0.9) 70%)",
              border: "1px solid rgba(124,58,237,0.35)",
            }}
          >
            <h2 className="font-display display-wide text-2xl md:text-3xl font-extrabold leading-tight" style={{ textWrap: "balance" }}>
              Motoru çalıştır. Gerisini izle.
            </h2>
            <p className="text-slate-300 mt-4 max-w-md mx-auto">Mağazanı bağla; 7 gün, 50 ürün, kredi kartı yok.</p>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-xl font-bold text-white mt-7 transition-transform hover:scale-[1.03]"
              style={{ background: "#7c3aed", boxShadow: "0 14px 40px rgba(124,58,237,0.5)" }}
            >
              7 Gün Ücretsiz Dene <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        {/* ══ İç bağlantılar ══ */}
        <section className="max-w-3xl mx-auto px-6 py-10 pb-16">
          <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-tight">Diğer pazar yerleri</h2>
          <ul className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {others.map((o) => (
              <li key={o.path}>
                <Link
                  href={o.path}
                  className="block rounded-2xl px-5 py-4 transition-colors hover:bg-white/5"
                  style={{ border: `1px solid ${o.accent}33` }}
                >
                  <span className="font-bold text-white text-sm">{o.navLabel}</span>
                  <span className="flex items-center gap-1 text-xs mt-1.5" style={{ color: o.accent }}>
                    Detaylı bilgi <ArrowRight className="h-3 w-3" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {posts.length > 0 && (
            <>
              <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-tight mt-12">İlgili rehberler</h2>
              <ul className="mt-5 space-y-2.5">
                {posts.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/blog/${p.slug}`} className="text-slate-300 hover:text-white underline underline-offset-4 decoration-white/20 hover:decoration-white/60 transition-colors">
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          {page.tool && (
            <>
              <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-tight mt-12">Ücretsiz araç</h2>
              <p className="mt-5">
                <Link href={page.tool.path} className="text-slate-300 hover:text-white underline underline-offset-4 decoration-white/20 hover:decoration-white/60 transition-colors">
                  {page.tool.label}
                </Link>
              </p>
              <p className="mt-1.5 text-sm text-slate-400">{page.tool.description}</p>
            </>
          )}

          <p className="mt-10 text-sm text-slate-500">
            Tüm özellikleri ve sık sorulan soruları <Link href="/" className="text-slate-300 hover:text-white underline underline-offset-4">ana sayfada</Link> bulabilirsin.
          </p>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
