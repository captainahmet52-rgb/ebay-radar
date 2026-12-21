import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { MarketingShell, MARKETING_VIEWPORT } from "@/components/marketing/marketing-shell";
import { BLOG_POSTS, getPost, relatedPosts } from "@/content/blog";
import { formatPostDate, readingMinutes, slugifyHeading } from "@/lib/blog-utils";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";
import { SITE, absoluteUrl } from "@/lib/site";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const viewport = MARKETING_VIEWPORT;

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
    <MarketingShell current="/blog">
      <JsonLd data={articleJsonLd} />
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: "Blog", path: "/blog" },
          { name: post.title, path: `/blog/${post.slug}` },
        ])}
      />

      <div className="wrap mk-postpage">
        <header className="mk-posthead">
          <nav aria-label="Sayfa yolu" className="mk-crumb">
            <ol>
              <li><Link href="/">Ana Sayfa</Link></li>
              <li><Link href="/blog">Blog</Link></li>
            </ol>
          </nav>
          <p className="mk-post-meta mk-post-meta-row">
            <span className="mk-cat">{post.category}</span>
            <span>
              <time dateTime={post.date}>{formatPostDate(post.date)}</time>
              {" · "}
              {readingMinutes(post)} dk okuma
              {" · "}
              {SITE.name}
            </span>
          </p>
          <h1>{post.title}</h1>
          <p className="mk-intro">{post.intro}</p>
        </header>

        <div className="mk-postgrid">
          <nav aria-label="İçindekiler" className="mk-toc">
            <p>İçindekiler</p>
            <ol>
              {post.sections.map((s) => (
                <li key={s.heading}>
                  <a href={`#${slugifyHeading(s.heading)}`}>{s.heading}</a>
                </li>
              ))}
            </ol>
          </nav>

          <div className="mk-postcol">
            <article className="mk-article">
              {post.sections.map((section) => (
                <section key={section.heading} id={slugifyHeading(section.heading)}>
                  <h2>{section.heading}</h2>
                  {section.paragraphs.map((text) => <p key={text.slice(0, 48)}>{text}</p>)}
                  {section.bullets && (
                    <ul className="mk-list">
                      {section.bullets.map((b) => <li key={b}>{b}</li>)}
                    </ul>
                  )}
                  {section.steps && (
                    <ol className="mk-list">
                      {section.steps.map((st) => <li key={st}>{st}</li>)}
                    </ol>
                  )}
                </section>
              ))}
            </article>

            {/* Yazıdaki süreci otomatikleştir */}
            <aside className="mk-aside">
              <div>
                <h2>Bu süreci elle yürütmek zorunda değilsin</h2>
                <p>
                  Listeleme, fiyat ve stok takibi gibi tekrar eden işleri Lean Automation ile otomatikleştirebilirsin.{" "}
                  <Link href={post.landingPath}>{post.landingLabel}</Link>{" "}
                  sayfasında neler yaptığını görebilirsin.
                </p>
                {post.tool && (
                  <p>
                    Rakamları kendin denemek istersen{" "}
                    <Link href={post.tool.path}>{post.tool.label}</Link>{" "}
                    ücretsiz ve kayıt gerektirmez.
                  </p>
                )}
                <Link href="/register" className="btn btn-white">
                  7 Gün Ücretsiz Dene <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </div>
              <Image src="/brand/ahtapot-kutluyor.webp" width={640} height={640} alt="Kutlama yapan mor ahtapot maskotu" sizes="150px" />
            </aside>

            {more.length > 0 && (
              <section className="mk-morepost">
                <h2>Diğer rehberler</h2>
                <ul className="mk-links">
                  {more.map((p) => (
                    <li key={p.slug}><Link href={`/blog/${p.slug}`}>{p.title}</Link></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </div>
    </MarketingShell>
  );
}
