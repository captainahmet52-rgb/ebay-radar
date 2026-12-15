import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";
import { BLOG_POSTS, getPost, relatedPosts } from "@/content/blog";
import { formatPostDate, readingMinutes, slugifyHeading } from "@/lib/blog-utils";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
import { SITE, absoluteUrl } from "@/lib/site";

interface PageProps {
  params: Promise<{ slug: string }>;
}

// Yalnız içerik modülündeki yazılar vardır; bilinmeyen slug 404 verir.
export const dynamicParams = false;

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) return {};
  return buildPageMetadata({
    path: `/blog/${post.slug}`,
    title: post.title,
    description: post.description,
    type: "article",
    publishedTime: post.date,
  });
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();

  const url = absoluteUrl(`/blog/${post.slug}`);
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    inLanguage: "tr-TR",
    datePublished: post.date,
    dateModified: post.date,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    author: { "@type": "Organization", name: SITE.name, url: SITE.url },
    publisher: { "@id": `${SITE.url}/#organization` },
  };
  const more = relatedPosts(post.slug, 4);

  return (
    <div className="min-h-screen text-white overflow-x-hidden" style={{ background: "#050508" }}>
      <JsonLd data={articleJsonLd} />
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: "Blog", path: "/blog" },
          { name: post.title, path: `/blog/${post.slug}` },
        ])}
      />

      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden>
        <div
          className="absolute -top-32 left-1/2 -translate-x-1/2 w-[110vw] h-[75vh]"
          style={{ background: "radial-gradient(ellipse at top, rgba(88,28,220,0.3) 0%, rgba(60,20,180,0.08) 45%, transparent 72%)" }}
        />
      </div>

      <SiteHeader />

      <main className="relative z-10 max-w-3xl mx-auto px-6 pt-12 md:pt-16 pb-20">
        <nav aria-label="Sayfa yolu" className="text-xs text-slate-500">
          <ol className="flex flex-wrap items-center gap-2">
            <li><Link href="/" className="hover:text-white transition-colors">Ana Sayfa</Link></li>
            <li aria-hidden>/</li>
            <li><Link href="/blog" className="hover:text-white transition-colors">Blog</Link></li>
          </ol>
        </nav>

        <article className="mt-6">
          <header>
            <p className="text-xs text-slate-500">
              <span className="text-violet-300 font-semibold">{post.category}</span>
              {" · "}
              <time dateTime={post.date}>{formatPostDate(post.date)}</time>
              {" · "}
              {readingMinutes(post)} dk okuma
              {" · "}
              {SITE.name}
            </p>
            <h1 className="font-display display-wide font-extrabold leading-[1.1] text-[clamp(1.75rem,5.6vw,2.7rem)] mt-3" style={{ textWrap: "balance" }}>
              {post.title}
            </h1>
            <p className="text-slate-300 text-lg leading-[1.7] mt-6 max-w-[70ch]">{post.intro}</p>
          </header>

          <nav aria-label="İçindekiler" className="mt-8 rounded-2xl px-5 py-4" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">İçindekiler</p>
            <ol className="mt-3 space-y-1.5 text-sm list-decimal list-inside text-slate-300">
              {post.sections.map((s) => (
                <li key={s.heading}>
                  <a href={`#${slugifyHeading(s.heading)}`} className="hover:text-white underline underline-offset-4 decoration-white/20 hover:decoration-white/60 transition-colors">
                    {s.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="mt-4">
            {post.sections.map((section) => (
              <section key={section.heading} id={slugifyHeading(section.heading)} className="pt-8 scroll-mt-24">
                <h2 className="font-display display-wide text-2xl font-extrabold leading-tight" style={{ textWrap: "balance" }}>
                  {section.heading}
                </h2>
                {section.paragraphs.map((text) => (
                  <p key={text.slice(0, 48)} className="text-slate-300 text-[17px] leading-[1.8] mt-4 max-w-[70ch]">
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
                {section.steps && (
                  <ol className="mt-4 space-y-3 list-decimal pl-6 max-w-[70ch] marker:text-violet-400 marker:font-bold">
                    {section.steps.map((st) => (
                      <li key={st} className="text-slate-300 text-[16px] leading-[1.7] pl-1">{st}</li>
                    ))}
                  </ol>
                )}
              </section>
            ))}
          </div>
        </article>

        {/* CTA: yazıdaki süreci otomatikleştir */}
        <aside
          className="mt-14 rounded-3xl py-10 px-8"
          style={{
            background: "radial-gradient(circle at 50% 0%, rgba(124,58,237,0.28), rgba(8,7,14,0.9) 70%)",
            border: "1px solid rgba(124,58,237,0.35)",
          }}
        >
          <h2 className="font-display display-wide text-xl md:text-2xl font-extrabold leading-tight" style={{ textWrap: "balance" }}>
            Bu süreci elle yürütmek zorunda değilsin
          </h2>
          <p className="text-slate-300 mt-3 max-w-[56ch] leading-relaxed">
            Listeleme, fiyat ve stok takibi gibi tekrar eden işleri Lean Automation ile otomatikleştirebilirsin.{" "}
            <Link href={post.landingPath} className="text-white font-semibold underline underline-offset-4 decoration-white/40 hover:decoration-white">
              {post.landingLabel}
            </Link>{" "}
            sayfasında neler yaptığını görebilirsin.
          </p>
          {post.tool && (
            <p className="text-slate-300 mt-3 max-w-[56ch] leading-relaxed">
              Rakamları kendin denemek istersen{" "}
              <Link href={post.tool.path} className="text-white font-semibold underline underline-offset-4 decoration-white/40 hover:decoration-white">
                {post.tool.label}
              </Link>{" "}
              ücretsiz ve kayıt gerektirmez.
            </p>
          )}
          <Link
            href="/register"
            className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-bold text-white mt-6 transition-transform hover:scale-[1.03]"
            style={{ background: "#7c3aed", boxShadow: "0 14px 40px rgba(124,58,237,0.5)" }}
          >
            7 Gün Ücretsiz Dene <ArrowRight className="h-4 w-4" />
          </Link>
        </aside>

        {more.length > 0 && (
          <section className="mt-14">
            <h2 className="font-display display-wide text-xl font-extrabold">Diğer rehberler</h2>
            <ul className="mt-4 space-y-2.5">
              {more.map((p) => (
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
