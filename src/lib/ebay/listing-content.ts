// eBay ilan İÇERİĞİ orkestrasyonu — yayından hemen önce çalışır:
//
//   1) Amazon ayrıntıları (marka, maddeler, tablo, görseller) — ürün başına bir kez
//   2) VeRO / yasaklı marka kontrolü → riskliyse ilan HİÇ çıkmaz (para da harcanmaz)
//   3) 3 AI görsel (SharkAPI) → hâlâ üretiliyorsa MediaPendingError (iş sonra tekrar)
//   4) AI başlık + HTML açıklama + item specifics — ürün×pazar×kategori başına bir kez
//   5) Görseller eBay Picture Services'e kopyalanır (kalıcı, eBay'de barınır)
//
// Hiçbir yardımcı servis (SharkAPI, Anthropic, ScrapingBee) ilanı DURDURMAZ:
// biri yoksa / patlarsa daha basit içeriğe düşülür. Durduran tek şey VeRO riskidir.

import { prisma } from "@/lib/prisma";
import { ensureAmazonDetails, type AmazonDetails } from "@/lib/amazon-details";
import { getAspectsForCategory, type CategoryAspect } from "@/lib/ebay/taxonomy";
import { advanceEbayImages } from "@/lib/ebay/listing-media";
import {
  fallbackEbayCopy,
  generateEbayCopy,
  isEbayCopyConfigured,
  languageFor,
  type EbayCopy,
  type EbayCopyInput,
} from "@/lib/ebay/listing-copy";
import { checkVero } from "@/lib/ebay/vero";
import { uploadSiteHostedPicture } from "@/lib/ebay/trading";

/** Hata değil, "birazdan tekrar dene" — worker işi gecikmeli yeniden kuyruğa koyar. */
export class RetryLaterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryLaterError";
  }
}

/** Görseller hâlâ üretiliyor — iş birkaç dakika sonra yeniden denenmeli. */
export class MediaPendingError extends RetryLaterError {
  constructor() {
    super("Görseller hazırlanıyor (SharkAPI) — hazır olunca ilan otomatik yayınlanacak");
    this.name = "MediaPendingError";
  }
}

/** VeRO riskli marka — ilan çıkmaz, tekrar denenmez. */
export class VeroBlockedError extends Error {
  constructor(reason: string) {
    super(`${reason} — hesabın kapanmaması için ilan gönderilmedi`);
    this.name = "VeroBlockedError";
  }
}

export interface PreparedContent {
  title: string;
  description: string;
  aspects: Record<string, string[]>;
  imageUrls: string[];
  brand: string | null;
}

/** eBay ilan başına en fazla 24 görsel; biz 3 AI görsel kullanıyoruz. */
const LISTING_IMAGE_COUNT = 3;

/** AI görsel yoksa: Amazon görselleri (yüksek çözünürlük) → tek görsel (saf). */
export function fallbackImages(details: AmazonDetails | null, imageUrl: string | null): string[] {
  const list = details?.images.length ? details.images : imageUrl ? [imageUrl] : [];
  return list.slice(0, LISTING_IMAGE_COUNT);
}

async function ensureCopy(
  productId: string,
  marketplace: string,
  categoryId: string,
  input: EbayCopyInput,
  log: (msg: string) => void
): Promise<EbayCopy> {
  const cached = await prisma.ebayListingContent.findUnique({
    where: { productId_marketplace_categoryId: { productId, marketplace, categoryId } },
  });
  if (cached) {
    return {
      title: cached.title,
      description: cached.description,
      aspects: (cached.aspects ?? {}) as Record<string, string[]>,
    };
  }
  if (!isEbayCopyConfigured()) return fallbackEbayCopy(input);
  try {
    const copy = await generateEbayCopy(input);
    await prisma.ebayListingContent
      .upsert({
        where: { productId_marketplace_categoryId: { productId, marketplace, categoryId } },
        create: { productId, marketplace, categoryId, ...copy },
        update: {},
      })
      .catch((err: unknown) => log(`eBay metni kaydedilemedi: ${err instanceof Error ? err.message : String(err)}`));
    return copy;
  } catch (err) {
    log(`AI eBay metni üretilemedi, basit metinle devam: ${err instanceof Error ? err.message : String(err)}`);
    return fallbackEbayCopy(input);
  }
}

/** Görselleri EPS'e kopyalar; kopyalanamayan görsel orijinal URL ile kalır. */
async function hostOnEbay(
  urls: string[],
  marketplace: string,
  accessToken: string,
  log: (msg: string) => void
): Promise<string[]> {
  const out: string[] = [];
  for (const url of urls) {
    try {
      const up = await uploadSiteHostedPicture(marketplace, accessToken, url);
      if (up.ok && up.fullUrl) out.push(up.fullUrl);
      else {
        log(`EPS yükleme reddedildi: ${up.errors.join("; ").slice(0, 200)}`);
        out.push(url);
      }
    } catch (err) {
      log(`EPS yükleme hatası: ${err instanceof Error ? err.message : String(err)}`);
      out.push(url);
    }
  }
  return out;
}

export interface PrepareOptions {
  productId: string;
  marketplace: string;
  categoryId: string;
  accessToken: string;
  log?: (msg: string) => void;
}

/**
 * İlan içeriğini hazırlar.
 * @throws VeroBlockedError riskli markada; MediaPendingError görseller üretilirken
 */
export async function prepareListingContent(opts: PrepareOptions): Promise<PreparedContent> {
  const log = opts.log ?? ((m: string) => console.warn(`[ebay/content] ${m}`));
  const product = await prisma.product.findUnique({
    where: { id: opts.productId },
    select: { title: true, imageUrl: true, asin: true },
  });
  if (!product) throw new Error(`Ürün bulunamadı: ${opts.productId}`);
  const amazonTitle = product.title ?? `Item ${product.asin}`;

  const details = await ensureAmazonDetails(opts.productId, log);

  const vero = await checkVero({ brand: details?.brand ?? null, title: amazonTitle });
  if (vero.blocked) throw new VeroBlockedError(vero.reason ?? "VeRO riski");

  const media = await advanceEbayImages(opts.productId);
  if (media.state === "pending") throw new MediaPendingError();
  if (media.state === "failed" || media.state === "unavailable") {
    log(`AI görsel yok (${media.reason}) — Amazon görselleriyle devam`);
  }

  let aspects: CategoryAspect[] = [];
  try {
    aspects = await getAspectsForCategory(opts.categoryId, opts.marketplace);
  } catch (err) {
    log(`Kategori özellikleri alınamadı: ${err instanceof Error ? err.message : String(err)}`);
  }

  const copy = await ensureCopy(
    opts.productId,
    opts.marketplace,
    opts.categoryId,
    { amazonTitle, details, aspects, language: languageFor(opts.marketplace) },
    log
  );

  const sourceImages = media.state === "ready" ? media.urls : fallbackImages(details, product.imageUrl);
  const imageUrls = await hostOnEbay(sourceImages, opts.marketplace, opts.accessToken, log);

  return { ...copy, imageUrls, brand: details?.brand ?? null };
}
