// Amazon ürün AYRINTILARI — eBay ilan içeriği (başlık/açıklama/item specifics) ve
// AI görsellerin referansı için. Fiyat/stok taraması (scraper.ts) sık çalışır ve
// yalnız başlık + tek görsel okur; bu modül ürün başına BİR KEZ çalışır ve
// marka, madde madde özellikler, teknik tablo ve yüksek çözünürlüklü görselleri çeker.
//
// Saf normalizasyon (normalizeAmazonDetails) ayrı ve test edilebilir; ağ çağrısı
// ScrapingBee extract_rules ile (DIY scraper yok — CLAUDE.md kararı).

import { prisma } from "@/lib/prisma";
import { AMAZON_DOMAINS, ScraperOutOfCreditsError } from "@/lib/scraper";

const SCRAPINGBEE_URL = "https://app.scrapingbee.com/api/v1/";
const MAX_BULLETS = 10;
const MAX_SPECS = 40;
const MAX_IMAGES = 6;

export interface AmazonDetails {
  brand: string | null;
  bullets: string[];
  specs: Record<string, string>;
  images: string[];
}

interface RawSpecRow {
  k?: string | null;
  v?: string | null;
}

export interface RawAmazonDetails {
  brand?: string | null;
  bullets?: (string | null)[] | null;
  specs?: RawSpecRow[] | null;
  detail_bullets?: RawSpecRow[] | null;
  landing_hires?: string | null;
  thumbs?: (string | null)[] | null;
}

// Amazon tablolarındaki görünmez yön işaretleri ve "Key : " kalıntıları
const INVISIBLE = /[‎‏​ ]/g;

function cleanText(text: string | null | undefined): string {
  return (text ?? "").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
}

function cleanKey(text: string | null | undefined): string {
  return cleanText(text).replace(/\s*:\s*$/, "").replace(/^\s*:\s*/, "").trim();
}

/** "Visit the Anker Store" / "Brand: Anker" → "Anker" */
export function parseBrand(raw: string | null | undefined): string | null {
  let t = cleanText(raw);
  if (!t) return null;
  t = t
    .replace(/^visit the\s+/i, "")
    .replace(/\s+store$/i, "")
    .replace(/^brand\s*:\s*/i, "")
    .replace(/^marke\s*:\s*/i, "")
    .replace(/^besuchen sie den\s+/i, "")
    .replace(/-store$/i, "")
    .trim();
  return t.length >= 2 && t.length <= 60 ? t : null;
}

/** Küçük resim URL'sini büyük boyuta çevirir (…_AC_US40_.jpg → …_AC_SL1500_.jpg). */
export function toHiResImage(url: string): string {
  return url.replace(/\._[A-Z0-9_,]+_\.(jpg|jpeg|png|webp)$/i, "._AC_SL1500_.$1");
}

// Amazon'un tabloda tuttuğu ama ilan özelliği olmayan satırlar
const SPEC_SKIP = /^(customer reviews|best sellers rank|asin|date first available|kundenrezensionen|amazon bestseller-rang)$/i;

/** ScrapingBee çıktısını temiz, sınırlı bir yapıya çevirir (saf). */
export function normalizeAmazonDetails(raw: RawAmazonDetails): AmazonDetails {
  const bullets: string[] = [];
  for (const b of raw.bullets ?? []) {
    const t = cleanText(b);
    if (t.length >= 5 && !bullets.includes(t)) bullets.push(t);
    if (bullets.length >= MAX_BULLETS) break;
  }

  const specs: Record<string, string> = {};
  for (const row of [...(raw.specs ?? []), ...(raw.detail_bullets ?? [])]) {
    const k = cleanKey(row?.k);
    const v = cleanText(row?.v);
    if (!k || !v || k.length > 60 || v.length > 200 || SPEC_SKIP.test(k)) continue;
    if (!(k in specs)) specs[k] = v;
    if (Object.keys(specs).length >= MAX_SPECS) break;
  }

  const images: string[] = [];
  const push = (u: string | null | undefined) => {
    if (!u || !/^https:\/\//.test(u) || /sprite|transparent-pixel|play-icon/i.test(u)) return;
    const hi = toHiResImage(u);
    if (!images.includes(hi)) images.push(hi);
  };
  push(raw.landing_hires);
  for (const t of raw.thumbs ?? []) {
    if (images.length >= MAX_IMAGES) break;
    push(t);
  }

  const brand = parseBrand(raw.brand) ?? parseBrand(specs["Brand"] ?? specs["Marke"] ?? null);
  return { brand, bullets, specs, images };
}

const EXTRACT_RULES = JSON.stringify({
  brand: "#bylineInfo",
  bullets: { selector: "#feature-bullets li span.a-list-item", type: "list" },
  specs: {
    selector:
      "#productOverview_feature_div tr, #productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr",
    type: "list",
    output: { k: "th, td.a-span3", v: "td.a-span9, td" },
  },
  detail_bullets: {
    selector: "#detailBullets_feature_div li",
    type: "list",
    output: { k: "span.a-text-bold", v: "span.a-list-item > span:last-child" },
  },
  landing_hires: { selector: "#landingImage", output: "@data-old-hires" },
  thumbs: { selector: "#altImages li.imageThumbnail img", type: "list", output: "@src" },
});

/** Amazon ayrıntılarını ScrapingBee ile çeker (ağ). */
export async function fetchAmazonDetails(asin: string, market = "US"): Promise<AmazonDetails> {
  const apiKey = process.env.SCRAPINGBEE_API_KEY;
  if (!apiKey) throw new Error("SCRAPINGBEE_API_KEY tanımlı değil");
  const { url: domain, country } = AMAZON_DOMAINS[market] ?? AMAZON_DOMAINS.US;

  const run = async (renderJs: boolean): Promise<RawAmazonDetails> => {
    const params = new URLSearchParams({
      api_key: apiKey,
      url: `${domain}/dp/${asin}`,
      render_js: renderJs ? "true" : "false",
      country_code: country,
      extract_rules: EXTRACT_RULES,
    });
    const res = await fetch(`${SCRAPINGBEE_URL}?${params.toString()}`, {
      signal: AbortSignal.timeout(120_000),
    });
    if (res.status === 402) throw new ScraperOutOfCreditsError();
    if (!res.ok) throw new Error(`ScrapingBee ayrıntı hatası: ${res.status}`);
    return (await res.json()) as RawAmazonDetails;
  };

  let details = normalizeAmazonDetails(await run(false));
  // Bot duvarı: hiçbir alan gelmediyse bir kez JS render ile dene
  if (!details.bullets.length && !details.images.length && !details.brand) {
    details = normalizeAmazonDetails(await run(true));
  }
  return details;
}

export function readStoredDetails(value: unknown): AmazonDetails | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<AmazonDetails>;
  if (!Array.isArray(v.bullets) || !Array.isArray(v.images) || typeof v.specs !== "object") return null;
  return {
    brand: typeof v.brand === "string" ? v.brand : null,
    bullets: v.bullets.filter((b): b is string => typeof b === "string"),
    specs: (v.specs ?? {}) as Record<string, string>,
    images: v.images.filter((i): i is string => typeof i === "string"),
  };
}

/**
 * Ürünün Amazon ayrıntılarını döner; yoksa bir kez çekip saklar.
 * Çekilemezse (kredi bitti dahil) null — ilan yine çıkar, sadece daha zayıf içerikle.
 */
export async function ensureAmazonDetails(
  productId: string,
  log: (msg: string) => void = () => {}
): Promise<AmazonDetails | null> {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { asin: true, amazonMarket: true, amazonDetails: true },
  });
  if (!product) return null;
  const stored = readStoredDetails(product.amazonDetails);
  if (stored) return stored;

  try {
    const details = await fetchAmazonDetails(product.asin, product.amazonMarket ?? "US");
    await prisma.product.update({
      where: { id: productId },
      data: { amazonDetails: details as object, amazonDetailsAt: new Date() },
    });
    return details;
  } catch (err) {
    log(`Amazon ayrıntıları çekilemedi (${product.asin}): ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
