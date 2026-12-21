import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { JsonLd } from "@/components/structured-data";
import { MarketingShell, MARKETING_VIEWPORT } from "@/components/marketing/marketing-shell";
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

export const viewport = MARKETING_VIEWPORT;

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
    <MarketingShell current="/blog">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Ana Sayfa", path: "/" },
          { name: "Blog", path: "/blog" },
        ])}
      />
      <JsonLd data={blogJsonLd} />

      <header className="mk-hero">
        <div className="wrap mk-hero-in">
          <div className="mk-hero-copy">
            <nav aria-label="Sayfa yolu" className="mk-crumb">
              <ol>
                <li><Link href="/">Ana Sayfa</Link></li>
                <li aria-current="page">Blog</li>
              </ol>
            </nav>
            <h1>Dropshipping ve pazar yeri rehberleri</h1>
            <p className="mk-lead">
              eBay, Amazon ve Etsy&apos;de satış yapmak isteyenler için sade ve uygulanabilir Türkçe rehberler.
            </p>
          </div>
          <div className="mk-art">
            <Image src="/brand/ahtapot-dusunuyor.webp" width={640} height={640} alt="Düşünen mor ahtapot maskotu" priority sizes="(max-width: 819px) 180px, 280px" />
          </div>
        </div>
      </header>

      <div className="wrap">
        <ul className="mk-posts">
          {BLOG_POSTS.map((post) => (
            <li key={post.slug}>
              <article className="mk-post">
                <p className="mk-post-meta">
                  <span className="mk-cat">{post.category}</span>
                  <span>
                    <time dateTime={post.date}>{formatPostDate(post.date)}</time>
                    {" · "}
                    {readingMinutes(post)} dk okuma
                  </span>
                </p>
                <div>
                  <h2>
                    <Link href={`/blog/${post.slug}`}>{post.title}</Link>
                  </h2>
                  <p className="mk-post-desc">{post.description}</p>
                  <Link href={`/blog/${post.slug}`} className="mk-readmore">
                    Yazıyı oku <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </MarketingShell>
  );
}
