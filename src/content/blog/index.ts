import { AMAZON_TO_EBAY_POST } from "./amazondan-ebaye-dropshipping";
import { EBAY_DROPSHIPPING_POST } from "./ebay-dropshipping-nasil-yapilir";
import { EBAY_VERO_POST } from "./ebay-vero-nedir";
import { ETSY_START_POST } from "./etsyde-satisa-baslamak";
import type { BlogPost } from "./types";

export type { BlogPost, BlogSection } from "./types";

/** Yeniden eskiye sıralanır (aynı günde sıra bu listedeki sıradır). */
export const BLOG_POSTS: readonly BlogPost[] = [
  EBAY_DROPSHIPPING_POST,
  AMAZON_TO_EBAY_POST,
  EBAY_VERO_POST,
  ETSY_START_POST,
];

export function getPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((p) => p.slug === slug);
}

/** Aynı yazıyı atlayarak en fazla `limit` ilgili yazı döndürür. */
export function relatedPosts(slug: string, limit = 3): BlogPost[] {
  return BLOG_POSTS.filter((p) => p.slug !== slug).slice(0, limit);
}
