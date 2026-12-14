import type { Metadata } from "next";
import { SITE, absoluteUrl } from "@/lib/site";

interface PageSeoInput {
  /** Mutlak yol, ör. "/amazon-otomasyonu" */
  path: string;
  /** Marka dahil nihai <title> (şablon uygulanmaz) */
  title: string;
  description: string;
  type?: "website" | "article";
  /** Yalnız article için, ISO tarih */
  publishedTime?: string;
}

/**
 * Herkese açık pazarlama/blog sayfaları için tek tip metadata:
 * mutlak <title>, canonical, openGraph (layout'taki openGraph'ı tamamen ezdiği için
 * siteName/locale burada yeniden verilir) ve twitter kartı.
 */
export function buildPageMetadata({ path, title, description, type = "website", publishedTime }: PageSeoInput): Metadata {
  const url = absoluteUrl(path);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: {
      type,
      locale: SITE.locale,
      url,
      siteName: SITE.name,
      title,
      description,
      ...(type === "article" && publishedTime ? { publishedTime, authors: [SITE.name] } : {}),
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** BreadcrumbList JSON-LD (Ana Sayfa > ...ara > son). */
export function buildBreadcrumbJsonLd(items: ReadonlyArray<{ name: string; path: string }>): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/** FAQPage JSON-LD. */
export function buildFaqJsonLd(faq: ReadonlyArray<{ q: string; a: string }>): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}
