import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { BLOG_POSTS } from "@/content/blog";
import { formatPostDate, readingMinutes } from "@/lib/blog-utils";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
import { SITE, absoluteUrl } from "@/lib/site";

const TITLE = "Blog: Dropshipping ve Pazar Yeri Rehberleri | Lean Automation";
const DESCRIPTION =
  "eBay, Amazon ve Etsy'de satış yapmak isteyenler için Türkçe rehberler: dropshipping adımları, marka şikâyetlerinden korunma ve mağaza kurulumu.";

export const metadata: Metadata = buildPageMetadata({
  path: "/blog",
  title: TITLE,
  description: DESCRIPTION,
});

export default function BlogIndexPage() {
  const blogJsonLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    "@id": `${absoluteUrl("/blog")}#blog`,
    url: absoluteUrl("/blog"),
    name: `${SITE.name} Blog`,
    inLanguage: "tr-TR",
    publisher: { "@id": `${SITE.url}/#organization` },
    blogPost: BLOG_POSTS.map((p) => ({
      "@type": "BlogPosting",
      headline: p.title,
      url: absoluteUrl(`/blog/${p.slug}`),
      datePublished: p.date,
    })),
  };

  return (
    <div className="min-h-screen text-white overflow-x-hidden" style={{ background: "#050508" }}>
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: "Blog", path: "/blog" },
        ])}
      />
      <JsonLd data={blogJsonLd} />

      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden>
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[110vw] h-[75vh]"
          style={{ background: "radial-gradient(ellipse at top, rgba(88,28,220,0.35) 0%, rgba(60,20,180,0.1) 45%, transparent 72%)" }}
        />
      </div>

      <SiteHeader />

      <main className="relative z-10 max-w-3xl mx-auto px-6 pt-12 md:pt-16 pb-20">
        <nav aria-label="Sayfa yolu" className="text-xs text-slate-500">
          <ol className="flex items-center gap-2">
            <li><Link href="/" className="hover:text-white transition-colors">Ana Sayfa</Link></li>
            <li aria-hidden>/</li>
            <li className="text-slate-400" aria-current="page">Blog</li>
          </ol>
        </nav>

        <h1 className="font-display display-wide font-extrabold leading-[1.08] text-[clamp(1.9rem,6.4vw,3rem)] mt-6" style={{ textWrap: "balance" }}>
          Dropshipping ve pazar yeri rehberleri
        </h1>
        <p className="text-slate-300 text-base md:text-lg leading-relaxed mt-5 max-w-[62ch]">
          eBay, Amazon ve Etsy&apos;de satış yapmak isteyenler için sade ve uygulanabilir Türkçe rehberler.
        </p>

        <ul className="mt-12 space-y-5">
          {BLOG_POSTS.map((post) => (
            <li key={post.slug}>
              <article
                className="rounded-2xl p-6 transition-colors hover:bg-white/[0.03]"
                style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}
              >
                <p className="text-xs text-slate-500">
                  <span className="text-violet-300 font-semibold">{post.category}</span>
                  {" · "}
                  <time dateTime={post.date}>{formatPostDate(post.date)}</time>
                  {" · "}
                  {readingMinutes(post)} dk okuma
                </p>
                <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-snug mt-2">
                  <Link href={`/blog/${post.slug}`} className="hover:text-violet-300 transition-colors">
                    {post.title}
                  </Link>
                </h2>
                <p className="text-slate-400 text-[15px] leading-relaxed mt-3">{post.description}</p>
                <Link
                  href={`/blog/${post.slug}`}
                  className="inline-flex items-center gap-1.5 mt-4 text-sm font-semibold text-violet-300 hover:text-white transition-colors"
                >
                  Yazıyı oku <ArrowRight className="h-4 w-4" />
                </Link>
              </article>
            </li>
          ))}
        </ul>
      </main>

      <SiteFooter />
    </div>
  );
}
