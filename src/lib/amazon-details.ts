// Amazon ürün AYRINTILARI — eBay ilan içeriği (başlık/açıklama/item specifics) ve
// AI görsellerin referansı için. Stok/fiyat takibi (scanner/stock.ts) sık çalışır ve
// yalnız buy-box okur; bu modül ürün başına BİR KEZ, VDS ürün-verisi eklentisinin okuduğu
// sayfadan (ScanRequest "product") marka, madde madde özellikler, tablo ve görselleri alır.
//
// Saf dönüşümler (normalizeAmazonDetails, detailsFromProductResult) ayrı ve test edilebilir.

import { prisma } from "@/lib/prisma";
import { enqueueRequests } from "@/lib/scanner/requests";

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

/** Ham çıktıyı temiz, sınırlı bir yapıya çevirir (saf). */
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

/** "…See more" ile biten değer eklentinin kesik okuduğu açılır-kapanır metindir; özellik sayılmaz. */
const TRUNCATED_VALUE = /see more$/i;

/**
 * Eklentinin ürün sayfası sonucu (ScanRequest kind "product") → AmazonDetails (saf).
 * Sayfa yok / başka varyasyona yönlenmiş / işe yarar bir şey (marka, madde, görsel) yoksa null.
 */
export function detailsFromProductResult(result: unknown): AmazonDetails | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  if (r.page_ok === false || r.notFound === true || r.redirected === true) return null;

  const table = r.details && typeof r.details === "object" ? Object.entries(r.details as Record<string, unknown>) : [];
  const rows = [...table, ["UPC", r.upc], ["Part Number", r.part_number]]
    .filter((e): e is [string, string] => typeof e[1] === "string" && !TRUNCATED_VALUE.test(e[1].trim()))
    .map(([k, v]) => ({ k, v }));
  const images = Array.isArray(r.images) ? r.images.filter((i): i is string => typeof i === "string") : [];
  const bullets = Array.isArray(r.bullet_points) ? r.bullet_points.filter((b): b is string => typeof b === "string") : [];

  const details = normalizeAmazonDetails({
    brand: typeof r.brand === "string" ? r.brand : null,
    bullets,
    specs: rows,
    landing_hires: images[0],
    thumbs: images.slice(1),
  });
  return details.brand || details.bullets.length || details.images.length ? details : null;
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

/** Eklenti bu süre içinde ürüne bakmadıysa beklemekten vazgeçilir (ilan zayıf içerikle devam eder). */
const PENDING_GIVE_UP_MS = 3 * 3600_000;

/**
 * Ürünün Amazon ayrıntılarını döner. Kayıtlı yoksa VDS eklentisinin ürün sayfası okumasından alır
 * (ScanRequest "product"); eklenti henüz bakmadıysa sıraya alır ve "pending" döner.
 * Okunamadı / sayfa kullanılamaz / bekleme çok uzadı → null (ilan yine çıkar, daha zayıf içerikle).
 */
export async function ensureAmazonDetails(
  productId: string,
  log: (msg: string) => void = () => {}
): Promise<AmazonDetails | null | "pending"> {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { asin: true, amazonMarket: true, amazonDetails: true },
  });
  if (!product) return null;
  const stored = readStoredDetails(product.amazonDetails);
  if (stored) return stored;

  const asin = product.asin.toUpperCase();
  const market = product.amazonMarket ?? "US";
  const row = await prisma.scanRequest.findUnique({
    where: { kind_market_value: { kind: "product", market, value: asin } },
    select: { status: true, result: true, createdAt: true },
  });

  if (!row) {
    await enqueueRequests("product", market, [asin], "listing");
    return "pending";
  }
  if (row.status === "done") {
    const details = detailsFromProductResult(row.result);
    if (!details) {
      log(`Eklenti sayfası kullanılamadı (${asin}): sayfa yok / başka varyasyon / boş`);
      return null;
    }
    await prisma.product.update({
      where: { id: productId },
      data: { amazonDetails: details as object, amazonDetailsAt: new Date() },
    });
    return details;
  }
  if (row.status === "failed") {
    log(`Eklenti ürün sayfasını okuyamadı (${asin})`);
    return null;
  }
  if (Date.now() - row.createdAt.getTime() > PENDING_GIVE_UP_MS) {
    log(`Eklenti ${asin} için 3 saattir cevap vermedi — ilan zayıf içerikle devam ediyor`);
    return null;
  }
  await enqueueRequests("product", market, [asin], "listing"); // önceliği yükselt
  return "pending";
}
