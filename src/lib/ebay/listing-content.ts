// eBay ilan İÇERİĞİ orkestrasyonu — yayından hemen önce çalışır:
//
//   1) Amazon ayrıntıları (marka, maddeler, tablo, görseller) — ürün başına bir kez, VDS
//      eklentisinin okuduğu sayfadan; eklenti henüz bakmadıysa ilan BEKLER (details_pending)
//   2) VeRO / yasaklı marka kontrolü → riskliyse ilan HİÇ çıkmaz (para da harcanmaz)
//   3) 3 AI görsel (SharkAPI) → hâlâ üretiliyorsa MediaPendingError (iş sonra tekrar)
//   4) AI başlık + HTML açıklama + item specifics — ürün×pazar×kategori başına bir kez
//   5) Görseller eBay Picture Services'e kopyalanır (kalıcı, eBay'de barınır)
//
// Amazon'un başlığı, açıklaması ve görselleri eBay'e ASLA olduğu gibi gitmez:
// AI metin (Anthropic) ya da AI görsel (SharkAPI) yoksa / üretilemezse ilan
// YÜKLENMEZ — ContentHoldError ile beklemeye alınır, worker sonra tekrar dener
// (bkz. planHold). VeRO riski ise ilanı kalıcı durdurur.

import { prisma } from "@/lib/prisma";
import { ensureAmazonDetails } from "@/lib/amazon-details";
import { getAspectsForCategory, type CategoryAspect } from "@/lib/ebay/taxonomy";
import { advanceEbayImages } from "@/lib/ebay/listing-media";
import {
  generateEbayCopy,
  isEbayCopyConfigured,
  languageFor,
  type EbayCopy,
  type EbayCopyInput,
} from "@/lib/ebay/listing-copy";
import { checkVero } from "@/lib/ebay/vero";
import { finishListing } from "@/lib/ebay/listing-finish";
import { riskyProductReason } from "@/lib/risky-product";
import { dropBarcodeMpn, loadCompetitorHintsFor, trustedIdentifiers, type CompetitorHints } from "@/lib/ebay/competitor-hints";
import { uploadPictureFromUrl } from "@/lib/ebay/picture";
import { isSharkApiConfigured } from "@/lib/sharkapi";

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

export type HoldKind = "missing_keys" | "images_failed" | "copy_failed" | "details_pending";

/**
 * AI içerik hazır değil — ilan Amazon içeriğiyle yüklenmek yerine BEKLER.
 * Worker planHold'a göre gecikmeli tekrar dener; hak dolunca vazgeçer.
 */
export class ContentHoldError extends RetryLaterError {
  constructor(
    readonly kind: HoldKind,
    message: string,
    readonly productId: string | null = null
  ) {
    super(message);
    this.name = "ContentHoldError";
  }
}

export type HoldCounts = Partial<Record<HoldKind, number>>;

const HOUR_MS = 60 * 60 * 1000;

/** Bekleme türüne göre tekrar aralığı ve en fazla bekleme sayısı. */
export const HOLD_POLICY: Record<HoldKind, { delayMs: number; max: number }> = {
  // Anahtarlar girilene kadar saatte bir bak (3 gün)
  missing_keys: { delayMs: HOUR_MS, max: 72 },
  // Kapak üretilemedi → 6 saat sonra baştan üret (en fazla 1 kez: her tur 7 görsel parası)
  images_failed: { delayMs: 6 * HOUR_MS, max: 1 },
  // AI metin hatası (geçici API hatası / kurala uymayan çıktı / ücretsiz günlük kota bitti) →
  // saatte bir, 24 kez: günlük kota yenilenene kadar (1 gün) denemeye devam
  copy_failed: { delayMs: HOUR_MS, max: 24 },
  // VDS eklentisi ürün sayfasını henüz okumadı → 5 dakikada bir bak (en fazla 40 kez ≈ 3,5 saat)
  details_pending: { delayMs: 5 * 60_000, max: 40 },
};

/** Sonraki bekleme (saf): hak varsa gecikme + yeni sayaçlar, yoksa vazgeç. */
export function planHold(
  kind: HoldKind,
  holds: HoldCounts | undefined
): { giveUp: true } | { giveUp: false; delayMs: number; holds: HoldCounts } {
  const used = holds?.[kind] ?? 0;
  const policy = HOLD_POLICY[kind];
  if (used >= policy.max) return { giveUp: true };
  return { giveUp: false, delayMs: policy.delayMs, holds: { ...holds, [kind]: used + 1 } };
}

/** Metin AI için ikisinden biri yeterli: OmniRoute adresi ya da Anthropic anahtarı. */
const AI_TEXT_KEYS_LABEL = "OMNIROUTE_BASE_URL veya ANTHROPIC_API_KEY";

/** İlan için gereken ama tanımlı olmayan AI anahtarları. */
export function missingAiKeys(): string[] {
  const missing: string[] = [];
  if (!isEbayCopyConfigured()) missing.push(AI_TEXT_KEYS_LABEL);
  if (!isSharkApiConfigured()) missing.push("SHARKAPI_KEY");
  return missing;
}

export function missingKeysHold(missing: string[], productId: string | null = null): ContentHoldError {
  return new ContentHoldError(
    "missing_keys",
    `AI anahtarı eksik (${missing.join(", ")}) — Amazon içeriği kopyalanmasın diye ilan bekliyor; anahtar girilince otomatik yüklenecek`,
    productId
  );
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
  /** GERÇEK marka/MPN/UPC (yer tutucu değil, geçerli GTIN) — bilinmiyorsa null; asla uydurulmaz. */
  brand: string | null;
  mpn: string | null;
  upc: string | null;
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
  if (!isEbayCopyConfigured()) throw missingKeysHold([AI_TEXT_KEYS_LABEL], productId);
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
    const msg = err instanceof Error ? err.message : String(err);
    log(`AI eBay metni üretilemedi: ${msg}`);
    throw new ContentHoldError(
      "copy_failed",
      `AI başlık/açıklama yazılamadı (${msg.slice(0, 150)}) — ilan bekliyor, tekrar denenecek`,
      productId
    );
  }
}

/** AI görselleri EPS'e kopyalar; biri bile kopyalanamazsa hepsi kendi adresiyle kalır (eBay karışık listeyi reddedebilir). */
async function hostOnEbay(
  urls: string[],
  accessToken: string,
  log: (msg: string) => void
): Promise<string[]> {
  const out: string[] = [];
  for (const url of urls) {
    try {
      out.push(await uploadPictureFromUrl(accessToken, url));
    } catch (err) {
      log(`EPS yükleme hatası: ${err instanceof Error ? err.message : String(err)}`);
      return urls;
    }
  }
  return out;
}

export interface PrepareOptions {
  productId: string;
  marketplace: string;
  categoryId: string;
  accessToken: string;
  /**
   * Rakip eBay ilanı ipuçları. Verilmezse (undefined) ASIN ile depodan okunur; toplu çağıranlar
   * loadCompetitorHints ile TEK sorguda hazırlayıp verir (null = ipucu yok, tekrar sorgulama).
   */
  competitor?: CompetitorHints | null;
  /** İlanın sahibi: kendi yasaklı markaları ve ilan ayarları uygulanır. */
  userId?: string;
  log?: (msg: string) => void;
}

/**
 * İlan içeriğini hazırlar.
 * @throws VeroBlockedError riskli markada; MediaPendingError görseller üretilirken;
 *         ContentHoldError AI anahtarı yoksa / AI içerik üretilemediyse (Amazon içeriğine düşülmez)
 *         ya da eklenti ürün bilgisini henüz okumadıysa
 */
export async function prepareListingContent(opts: PrepareOptions): Promise<PreparedContent> {
  const log = opts.log ?? ((m: string) => console.warn(`[ebay/content] ${m}`));
  const missing = missingAiKeys();
  if (missing.length) throw missingKeysHold(missing, opts.productId);
  const product = await prisma.product.findUnique({
    where: { id: opts.productId },
    select: { title: true, asin: true, amazonMarket: true },
  });
  if (!product) throw new Error(`Ürün bulunamadı: ${opts.productId}`);
  const amazonTitle = product.title ?? `Item ${product.asin}`;

  const competitor = opts.competitor !== undefined ? opts.competitor : await loadCompetitorHintsFor(product.asin, product.amazonMarket);
  const details = await ensureAmazonDetails(opts.productId, log);
  // Ücretli görsel üretiminden ÖNCE: eklenti sayfayı okuyunca marka/özellikler doğru gelir
  if (details === "pending") {
    throw new ContentHoldError(
      "details_pending",
      "Ürün bilgisi VDS eklentisinden bekleniyor — ilan otomatik yayınlanacak",
      opts.productId
    );
  }

  const vero = await checkVero({ brand: details?.brand ?? null, title: amazonTitle }, opts.userId);
  if (vero.blocked) throw new VeroBlockedError(vero.reason ?? "VeRO riski");

  // Gıda/medikal/takviye: VeRO ile aynı kalıcı engel yolu (ilan duraklar, tekrar denenmez); görsel parası harcanmaz.
  const risky = riskyProductReason({
    title: `${amazonTitle} ${competitor?.title ?? ""}`,
    categoryPath: competitor?.categoryPath,
  });
  if (risky) throw new VeroBlockedError(`Gıda/medikal risk: ${risky}`);

  const media = await advanceEbayImages(opts.productId, languageFor(opts.marketplace));
  if (media.state === "pending") throw new MediaPendingError();
  if (media.state === "ai_failed") {
    throw new ContentHoldError(
      "copy_failed",
      `AI görsel planı/kontrolü yapılamadı (${media.reason}) — Amazon görseli kullanılmaz, ilan bekliyor`,
      opts.productId
    );
  }
  if (media.state === "failed" || media.state === "unavailable") {
    throw new ContentHoldError(
      "images_failed",
      `AI görseller üretilemedi (${media.reason}) — Amazon görseli kullanılmaz, ilan bekliyor`,
      opts.productId
    );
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
    { amazonTitle, details, aspects, language: languageFor(opts.marketplace), competitor },
    log
  );

  const imageUrls = await hostOnEbay(media.urls, opts.accessToken, log);

  const ids = trustedIdentifiers(details?.brand, competitor, details);
  const content = { ...copy, aspects: dropBarcodeMpn(copy.aspects), imageUrls, brand: ids.brand, mpn: ids.mpn, upc: ids.upc };
  if (!opts.userId) return content;
  // Kullanıcı ayarları yalnız burada uygulanır: metin önbelleği kullanıcılar arasında ortaktır
  const style = await prisma.user.findUnique({
    where: { id: opts.userId },
    select: { ebayStripBrand: true, ebayPhotosInDescription: true },
  });
  return finishListing(content, ids.brand, imageUrls, style);
}
