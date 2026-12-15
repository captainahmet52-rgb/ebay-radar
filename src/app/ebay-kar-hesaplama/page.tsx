import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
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

export default function Page() {
  const guides = page.guideSlugs
    .map((slug) => getPost(slug))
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

      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden>
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[110vw] h-[75vh]"
          style={{ background: "radial-gradient(ellipse at top, rgba(88,28,220,0.3) 0%, rgba(60,20,180,0.08) 45%, transparent 72%)" }}
        />
      </div>

      <SiteHeader />

      <main className="relative z-10">
        <section className="max-w-4xl mx-auto px-6 pt-12 md:pt-16 pb-8">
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
        </section>

        <section className="max-w-4xl mx-auto px-6 pb-8" aria-label="Hesaplama aracı">
          <EbayProfitCalculator />
        </section>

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
              <ul className="mt-4 space-y-2 list-disc pl-6 max-w-[70ch] marker:text-violet-400">
                {section.bullets.map((b) => (
                  <li key={b} className="text-slate-300 text-[16px] leading-[1.7] pl-1">{b}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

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

        <section className="max-w-3xl mx-auto px-6 py-8">
          <div
            className="rounded-3xl py-10 px-8"
            style={{
              background: "radial-gradient(circle at 50% 0%, rgba(124,58,237,0.28), rgba(8,7,14,0.9) 70%)",
              border: "1px solid rgba(124,58,237,0.35)",
            }}
          >
            <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-tight" style={{ textWrap: "balance" }}>
              Fiyat hesabını her ürün için elle yapmak zorunda değilsin
            </h2>
            <p className="text-slate-300 mt-3 max-w-[56ch] leading-relaxed">
              Lean Automation, Amazon maliyeti, eBay komisyonu ve hedef kârına göre fiyatı senin için geriye doğru hesaplar; fiyat ve stok değişimini sürekli izler.{" "}
              <Link href={EBAY_LANDING.path} className="text-white font-semibold underline underline-offset-4 decoration-white/40 hover:decoration-white">
                eBay dropshipping otomasyonu
              </Link>{" "}
              sayfasında ayrıntıları görebilirsin.
            </p>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-bold text-white mt-6 transition-transform hover:scale-[1.03]"
              style={{ background: "#7c3aed", boxShadow: "0 14px 40px rgba(124,58,237,0.5)" }}
            >
              7 Gün Ücretsiz Dene <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        {guides.length > 0 && (
          <section className="max-w-3xl mx-auto px-6 py-8 pb-16">
            <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-tight">İlgili rehberler</h2>
            <ul className="mt-5 space-y-2.5">
              {guides.map((p) => (
                <li key={p.slug}>
                  <Link href={`/blog/${p.slug}`} className="text-slate-300 hover:text-white underline underline-offset-4 decoration-white/20 hover:decoration-white/60 transition-colors">
                    {p.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
