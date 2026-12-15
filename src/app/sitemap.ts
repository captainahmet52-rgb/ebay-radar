import type { MetadataRoute } from "next";
import { BLOG_POSTS } from "@/content/blog";
import { LANDING_PAGES } from "@/content/landing";
import { EBAY_PROFIT_PAGE } from "@/content/tools/ebay-profit";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  return [
    {
      url: SITE.url,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    // Pazar yeri açılış sayfaları (herkese açık, statik)
    ...LANDING_PAGES.map((page) => ({
      url: `${SITE.url}${page.path}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.9,
    })),
    {
      url: `${SITE.url}/fiyatlar`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.9,
    },
    // Ücretsiz araç sayfası (herkese açık, statik)
    {
      url: `${SITE.url}${EBAY_PROFIT_PAGE.path}`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${SITE.url}/blog`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    ...BLOG_POSTS.map((post) => ({
      url: `${SITE.url}/blog/${post.slug}`,
      lastModified: new Date(post.date),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    // NOT: /amazon, /etsy ve /shopify UYGULAMA sayfalarıdır (client dashboard, girişe
    // yönlendirir) — sitemap'e KOYMA: bot'lara boş/redirect render olur, SEO'ya zarar.
    {
      url: `${SITE.url}/privacy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${SITE.url}/terms`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
