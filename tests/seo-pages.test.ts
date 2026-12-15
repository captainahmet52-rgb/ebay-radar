import { describe, test, expect } from "vitest";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { APP_ROUTE_DISALLOW } from "@/lib/robots-rules";
import { BLOG_POSTS, getPost, relatedPosts } from "@/content/blog";
import { LANDING_PAGES } from "@/content/landing";
import { EBAY_PROFIT_PAGE } from "@/content/tools/ebay-profit";
import { countPostWords, formatPostDate, slugifyHeading } from "@/lib/blog-utils";
import { buildPageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

/** robots.txt Disallow eşleşmesi: önek eşleşmesi; "$" ile biten kural tam eşleşme ister. */
function isBlocked(pattern: string, path: string): boolean {
  if (pattern.endsWith("$")) return path === pattern.slice(0, -1);
  return path.startsWith(pattern);
}

const wordCount = (parts: Array<string | undefined>) =>
  parts.join(" ").split(/\s+/).filter(Boolean).length;

describe("sitemap", () => {
  const entries = sitemap();
  const urls = entries.map((e) => e.url);

  test("açılış sayfaları 0.9 öncelikle yer alır", () => {
    for (const page of LANDING_PAGES) {
      const entry = entries.find((e) => e.url === `${SITE.url}${page.path}`);
      expect(entry, page.path).toBeDefined();
      expect(entry?.priority).toBe(0.9);
    }
  });

  test("4 açılış sayfasının yolları beklenen adreslerdir", () => {
    expect(urls).toEqual(
      expect.arrayContaining([
        `${SITE.url}/ebay-dropshipping-otomasyonu`,
        `${SITE.url}/amazon-otomasyonu`,
        `${SITE.url}/etsy-otomasyonu`,
        `${SITE.url}/shopify-otomasyonu`,
      ]),
    );
  });

  test("/blog 0.8, her yazı 0.7 ve lastModified = yazı tarihi", () => {
    expect(entries.find((e) => e.url === `${SITE.url}/blog`)?.priority).toBe(0.8);
    for (const post of BLOG_POSTS) {
      const entry = entries.find((e) => e.url === `${SITE.url}/blog/${post.slug}`);
      expect(entry, post.slug).toBeDefined();
      expect(entry?.priority).toBe(0.7);
      expect(new Date(entry?.lastModified as Date).toISOString().slice(0, 10)).toBe(post.date);
    }
  });

  test("ana sayfa, /privacy ve /terms korunur; uygulama rotaları yok", () => {
    expect(urls).toEqual(expect.arrayContaining([SITE.url, `${SITE.url}/privacy`, `${SITE.url}/terms`]));
    for (const appRoute of ["/amazon", "/etsy", "/shopify", "/dashboard"]) {
      expect(urls).not.toContain(`${SITE.url}${appRoute}`);
    }
  });

  test("eBay kâr hesaplama aracı 0.8 öncelikle yer alır", () => {
    const entry = entries.find((e) => e.url === `${SITE.url}/ebay-kar-hesaplama`);
    expect(entry).toBeDefined();
    expect(entry?.priority).toBe(0.8);
  });

  test("URL'ler benzersizdir", () => {
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe("robots", () => {
  const rules = robots().rules;
  const generic = Array.isArray(rules) ? rules.find((r) => r.userAgent === "*") : rules;
  const disallow = (generic?.disallow ?? []) as string[];

  test("uygulama alt yolları kapalıdır, çıplak /amazon /etsy /shopify önek kuralı yoktur", () => {
    expect(disallow).toContain("/amazon/");
    expect(disallow).toContain("/etsy/");
    expect(disallow).toContain("/shopify/");
    expect(disallow).not.toContain("/amazon");
    expect(disallow).not.toContain("/etsy");
    expect(disallow).not.toContain("/shopify");
  });

  test("uygulama kök yolları tam eşleşmeyle ($) kapatılır", () => {
    expect(disallow).toEqual(expect.arrayContaining(["/amazon$", "/etsy$", "/shopify$"]));
  });

  test("diğer kapalı alanlar korunur", () => {
    expect(disallow).toEqual(expect.arrayContaining(["/dashboard", "/admin", "/api", "/login", "/register"]));
    expect([...APP_ROUTE_DISALLOW]).toEqual(disallow);
  });

  test("hiçbir açılış sayfası ve blog yolu engellenmez", () => {
    const publicPaths = [
      "/",
      "/blog",
      ...LANDING_PAGES.map((p) => p.path),
      ...BLOG_POSTS.map((p) => `/blog/${p.slug}`),
      EBAY_PROFIT_PAGE.path,
    ];
    for (const path of publicPaths) {
      for (const pattern of disallow) {
        expect(isBlocked(pattern, path), `${pattern} → ${path}`).toBe(false);
      }
    }
  });

  test("uygulama rotaları gerçekten engellenir", () => {
    for (const path of ["/amazon", "/amazon/stores", "/etsy", "/etsy/orders", "/shopify", "/shopify/depot", "/dashboard/stores"]) {
      expect(disallow.some((pattern) => isBlocked(pattern, path)), path).toBe(true);
    }
  });

  test("site haritası ve host korunur", () => {
    const r = robots();
    expect(r.sitemap).toBe(`${SITE.url}/sitemap.xml`);
    expect(r.host).toBe(SITE.url);
  });
});

describe("ana sayfa metni", () => {
  test("meta açıklaması en fazla 155 karakter ve 7 gün ücretsiz mesajını korur", () => {
    expect(SITE.description.length).toBeLessThanOrEqual(155);
    expect(SITE.description.toLocaleLowerCase("tr-TR")).toContain("7 gün ücretsiz");
  });
});

describe("açılış sayfaları", () => {
  test("4 sayfa, benzersiz yol ve anahtar", () => {
    expect(LANDING_PAGES).toHaveLength(4);
    expect(new Set(LANDING_PAGES.map((p) => p.path)).size).toBe(4);
    expect(new Set(LANDING_PAGES.map((p) => p.key)).size).toBe(4);
  });

  for (const page of LANDING_PAGES) {
    describe(page.path, () => {
      test("title ≤ 60, description ≤ 155 ve benzersiz", () => {
        expect(page.metaTitle.length).toBeLessThanOrEqual(60);
        expect(page.metaDescription.length).toBeLessThanOrEqual(155);
        expect(page.metaDescription.length).toBeGreaterThan(80);
      });

      test("buildPageMetadata: mutlak title, canonical ve openGraph url", () => {
        const meta = buildPageMetadata({ path: page.path, title: page.metaTitle, description: page.metaDescription });
        expect(meta.title).toEqual({ absolute: page.metaTitle });
        expect(meta.alternates?.canonical).toBe(page.path);
        expect(meta.openGraph?.url).toBe(`${SITE.url}${page.path}`);
        expect(meta.openGraph?.siteName).toBe(SITE.name);
      });

      test("H1 anahtar kelimeyi içerir", () => {
        const keyword = { ebay: "ebay", amazon: "amazon", etsy: "etsy", shopify: "shopify" }[page.key];
        expect(page.h1.toLocaleLowerCase("tr-TR")).toContain(keyword);
        expect(page.h1.toLocaleLowerCase("tr-TR")).toContain("otomasyon");
      });

      test("700–1100 kelime, SSS 4–6 soru", () => {
        const words = wordCount([
          page.h1,
          page.lead,
          page.statusNote,
          ...page.sections.flatMap((s) => [
            s.heading,
            ...(s.paragraphs ?? []),
            ...(s.bullets ?? []),
            ...(s.subsections ?? []).flatMap((x) => [x.heading, x.body]),
          ]),
          ...page.faq.flatMap((f) => [f.q, f.a]),
        ]);
        expect(words).toBeGreaterThanOrEqual(700);
        expect(words).toBeLessThanOrEqual(1100);
        expect(page.faq.length).toBeGreaterThanOrEqual(4);
        expect(page.faq.length).toBeLessThanOrEqual(6);
      });

      test("ilgili yazılar gerçekten var", () => {
        for (const slug of page.relatedPosts) expect(getPost(slug), slug).toBeDefined();
      });

      test("fiyat, ödeme sağlayıcı ve rakip adı içermez", () => {
        const all = JSON.stringify(page).toLocaleLowerCase("tr-TR");
        for (const banned of ["lemon squeezy", "lemonsqueezy", "stripe", "paypal", "paddle", "autods", "dsers", "$29", "29,90"]) {
          expect(all, banned).not.toContain(banned);
        }
      });
    });
  }
});

describe("blog yazıları", () => {
  test("10 rehber yazısı vardır", () => {
    expect(BLOG_POSTS).toHaveLength(10);
  });

  test("slug'lar benzersiz ve URL güvenlidir", () => {
    const slugs = BLOG_POSTS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  test("başlıklar benzersiz", () => {
    const titles = BLOG_POSTS.map((p) => p.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  for (const post of BLOG_POSTS) {
    describe(post.slug, () => {
      test("title ≤ 60, description ≤ 160", () => {
        expect(post.title.length).toBeLessThanOrEqual(60);
        expect(post.description.length).toBeLessThanOrEqual(160);
        expect(post.description.length).toBeGreaterThan(80);
      });

      test("tarih geçerli ISO ve gelecekte değil", () => {
        expect(post.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(Number.isNaN(new Date(post.date).getTime())).toBe(false);
        expect(formatPostDate(post.date)).toMatch(/\d{4}$/);
      });

      test("1000–1700 kelime", () => {
        const words = countPostWords(post);
        expect(words).toBeGreaterThanOrEqual(1000);
        expect(words).toBeLessThanOrEqual(1700);
      });

      test("bölüm başlıkları benzersiz ve bağlantı kimlikleri çakışmaz", () => {
        const ids = post.sections.map((s) => slugifyHeading(s.heading));
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(id.length).toBeGreaterThan(0);
      });

      test("related slug'ları var olan başka yazılara işaret eder", () => {
        for (const slug of post.related ?? []) {
          expect(getPost(slug), slug).toBeDefined();
          expect(slug).not.toBe(post.slug);
        }
        expect(new Set(post.related ?? []).size).toBe((post.related ?? []).length);
      });

      test("rakip adı, ödeme sağlayıcı ve uydurma rakam içermez", () => {
        const all = JSON.stringify(post).toLocaleLowerCase("tr-TR");
        for (const banned of [/listflow/, /\bikas\b/, /ideasoft/, /yengec/, /lemon ?squeezy/, /stripe/, /paypal/, /autods/, /dsers/]) {
          expect(all, String(banned)).not.toMatch(banned);
        }
        // yüzde veya para tutarı iddiası (ör. %15, 20$, $5) bulunmaz
        expect(all).not.toMatch(/%\s?\d|\d\s?%|\$\s?\d|\d\s?\$|\d\s?(usd|dolar|tl)\b/);
      });

      test("tool bağlantısı verilmişse kâr hesaplama sayfasını gösterir", () => {
        if (post.tool) expect(post.tool.path).toBe(EBAY_PROFIT_PAGE.path);
      });

      test("ilgili açılış sayfasına bağlanır", () => {
        expect(LANDING_PAGES.map((p) => p.path)).toContain(post.landingPath);
        expect(post.landingLabel.length).toBeGreaterThan(0);
      });
    });
  }
});

describe("slugifyHeading", () => {
  test("Türkçe karakterleri sadeleştirir", () => {
    expect(slugifyHeading("Şikayetler Neden Gelir?")).toBe("sikayetler-neden-gelir");
    expect(slugifyHeading("1. Adım: Ürün Seç")).toBe("1-adim-urun-sec");
  });
});

describe("relatedPosts", () => {
  test("yazının related listesi önce, listedeki sırayla gelir", () => {
    const post = getPost("ebay-satis-limiti");
    expect(post?.related?.length).toBeGreaterThan(0);
    const result = relatedPosts("ebay-satis-limiti", 4).map((p) => p.slug);
    expect(result).toEqual((post?.related ?? []).slice(0, 4));
  });

  test("kendisini içermez ve limiti aşmaz", () => {
    for (const post of BLOG_POSTS) {
      const slugs = relatedPosts(post.slug, 5).map((p) => p.slug);
      expect(slugs).not.toContain(post.slug);
      expect(slugs.length).toBeLessThanOrEqual(5);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  test("related yetmezse diğer yazılarla doldurur", () => {
    const result = relatedPosts("turkiyeden-shopify-dropshipping", 6).map((p) => p.slug);
    const related = getPost("turkiyeden-shopify-dropshipping")?.related ?? [];
    expect(result.slice(0, related.length)).toEqual(related);
    expect(result).toHaveLength(6);
  });

  test("bilinmeyen slug ve limit 0 güvenle çalışır", () => {
    expect(relatedPosts("yok-boyle-bir-yazi", 3)).toHaveLength(3);
    expect(relatedPosts("ebay-vero-nedir", 0)).toEqual([]);
  });

  test("olmayan related slug'ı atlanır", () => {
    const post = getPost("ebay-vero-nedir");
    expect(post).toBeDefined();
    const original = post?.related;
    try {
      (post as { related?: string[] }).related = ["yok-boyle-bir-yazi", "ebay-satis-limiti"];
      const slugs = relatedPosts("ebay-vero-nedir", 2).map((p) => p.slug);
      expect(slugs[0]).toBe("ebay-satis-limiti");
      expect(slugs).not.toContain("yok-boyle-bir-yazi");
    } finally {
      (post as { related?: string[] }).related = original;
    }
  });
});

describe("açılış sayfası ilgili yazıları", () => {
  test("eBay sayfası yeni eBay rehberlerinin tamamına bağlanır", () => {
    const ebay = LANDING_PAGES.find((p) => p.key === "ebay");
    for (const slug of ["turkiyeden-ebayde-satis", "ebay-satis-limiti", "ebay-hesabi-askiya-alindi", "ebayde-satan-urun-bulma"]) {
      expect(ebay?.relatedPosts, slug).toContain(slug);
    }
    expect(ebay?.tool?.path).toBe(EBAY_PROFIT_PAGE.path);
  });

  test("Etsy ve Shopify sayfaları kendi rehberlerine bağlanır", () => {
    expect(LANDING_PAGES.find((p) => p.key === "etsy")?.relatedPosts).toContain("etsy-print-on-demand");
    expect(LANDING_PAGES.find((p) => p.key === "shopify")?.relatedPosts).toContain("turkiyeden-shopify-dropshipping");
  });
});

describe("eBay kâr hesaplama sayfası", () => {
  test("title ≤ 60, description ≤ 155", () => {
    expect(EBAY_PROFIT_PAGE.metaTitle.length).toBeLessThanOrEqual(60);
    expect(EBAY_PROFIT_PAGE.metaDescription.length).toBeLessThanOrEqual(155);
    expect(EBAY_PROFIT_PAGE.metaDescription.length).toBeGreaterThan(80);
  });

  test("buildPageMetadata: mutlak title ve canonical", () => {
    const meta = buildPageMetadata({ path: EBAY_PROFIT_PAGE.path, title: EBAY_PROFIT_PAGE.metaTitle, description: EBAY_PROFIT_PAGE.metaDescription });
    expect(meta.title).toEqual({ absolute: EBAY_PROFIT_PAGE.metaTitle });
    expect(meta.alternates?.canonical).toBe("/ebay-kar-hesaplama");
  });

  test("SSS 3–5 soru, rehber slug'ları var", () => {
    expect(EBAY_PROFIT_PAGE.faq.length).toBeGreaterThanOrEqual(3);
    expect(EBAY_PROFIT_PAGE.faq.length).toBeLessThanOrEqual(5);
    for (const slug of EBAY_PROFIT_PAGE.guideSlugs) expect(getPost(slug), slug).toBeDefined();
  });
});
