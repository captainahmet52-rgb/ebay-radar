import { AMAZON_TO_EBAY_POST } from "./amazondan-ebaye-dropshipping";
import { EBAY_DROPSHIPPING_POST } from "./ebay-dropshipping-nasil-yapilir";
import { EBAY_URUN_KONUMU_POST } from "./ebay-urun-konumu-kurali";
import { EBAYDE_URUN_LISTELEME_POST } from "./ebayde-urun-listeleme";
import { EBAY_HESABI_ASKIYA_POST } from "./ebay-hesabi-askiya-alindi";
import { EBAY_SATIS_LIMITI_POST } from "./ebay-satis-limiti";
import { EBAY_VERO_POST } from "./ebay-vero-nedir";
import { EBAYDE_SATAN_URUN_POST } from "./ebayde-satan-urun-bulma";
import { ETSY_POD_POST } from "./etsy-print-on-demand";
import { ETSY_START_POST } from "./etsyde-satisa-baslamak";
import { TURKIYEDEN_EBAYDE_SATIS_POST } from "./turkiyeden-ebayde-satis";
import { TURKIYEDEN_SHOPIFY_POST } from "./turkiyeden-shopify-dropshipping";
import type { BlogPost } from "./types";

export type { BlogPost, BlogSection, BlogTool } from "./types";

/** Yeniden eskiye sıralanır (aynı günde sıra bu listedeki sıradır). */
export const BLOG_POSTS: readonly BlogPost[] = [
  EBAY_URUN_KONUMU_POST,
  EBAYDE_URUN_LISTELEME_POST,
  TURKIYEDEN_EBAYDE_SATIS_POST,
  EBAY_SATIS_LIMITI_POST,
  EBAY_HESABI_ASKIYA_POST,
  EBAYDE_SATAN_URUN_POST,
  ETSY_POD_POST,
  TURKIYEDEN_SHOPIFY_POST,
  EBAY_DROPSHIPPING_POST,
  AMAZON_TO_EBAY_POST,
  EBAY_VERO_POST,
  ETSY_START_POST,
];

export function getPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((p) => p.slug === slug);
}

/**
 * Aynı yazıyı atlayarak en fazla `limit` ilgili yazı döndürür: önce yazının `related` listesi
 * (yalnız var olanlar, listedeki sırayla), kalan yer diğer yazılarla doldurulur.
 */
export function relatedPosts(slug: string, limit = 3): BlogPost[] {
  const post = getPost(slug);
  const picked: BlogPost[] = [];
  const seen = new Set<string>([slug]);
  const add = (p: BlogPost | undefined) => {
    if (!p || seen.has(p.slug)) return;
    seen.add(p.slug);
    picked.push(p);
  };
  for (const s of post?.related ?? []) add(getPost(s));
  for (const p of BLOG_POSTS) add(p);
  return picked.slice(0, Math.max(0, limit));
}
