// eBay Inventory + Offer API orkestrasyonu
//
// eBay'de üç ayrı kavram vardır:
//   SKU       — inventory item'ı tanımlar; biz üretiyoruz: "EBAY-{asin}"
//   offerId   — fiyat/koşul kaydı; eBay tarafından atanır
//   listingId — marketplace'teki aktif ilan ID'si; publish sonrası döner
//
// publishListing 3 adımlı zinciri orkestre eder:
//   createOrReplaceInventoryItem (SKU)
//       → createOffer (offerId)
//       → publishOffer (listingId)
//
// Zincir resume edilebilir: her aşama Listing.publishStage'e yazılır.
// Bir aşamada hata olursa Listing.lastEbayError yazılır ve hata fırlatılır
// (çağıran BullMQ job retry yapar; sonraki deneme kalınan aşamadan devam eder).
//
// Güvenlik: token/secret ASLA log'a veya hata mesajına yazılmaz.
// Token her zaman getValidToken üzerinden alınır (gerekirse otomatik yenilenir).

import { prisma } from "@/lib/prisma";
import { EbayClient } from "@/lib/ebay/client";
import { getValidToken } from "@/lib/ebay/oauth";
import { checkPoliciesValid, getPolicyIds } from "@/lib/ebay/account";
import { EbayReauthRequiredError, reauthListingError } from "@/lib/ebay/reauth";
import { pickFulfillmentPolicyId } from "@/lib/ebay/policy-defaults";
import { getRequiredAspects, suggestCategoryIdFor } from "@/lib/ebay/taxonomy";
import { identifierFields, loadCompetitorHintsFor } from "@/lib/ebay/competitor-hints";
import { resolveEbayMarketplace } from "@/lib/ebay-markets";
import {
  RetryLaterError,
  VeroBlockedError,
  prepareListingContent,
} from "@/lib/ebay/listing-content";

/** VeRO engeli mesaj öneki — poll-product bu ilanı yeniden yayına göndermez. */
export const VERO_ERROR_PREFIX = "VeRO engeli:";

// ─── publishStage sabitleri ────────────────────────────────────────────────────
// Sıralı aşamalar: pending_publish → inventory_done → offer_created → published
const STAGE_PENDING_PUBLISH = "pending_publish";
const STAGE_INVENTORY_DONE = "inventory_done";
const STAGE_OFFER_CREATED = "offer_created";
const STAGE_PUBLISHED = "published";


// ─── Dönüş tipi ────────────────────────────────────────────────────────────────

/** publishListing dönüş tipi — DB'ye yazılan üç tanımlayıcı */
export interface ListingIdentifiers {
  listingId: string; // eBay marketplace listing ID
  offerId: string; // fiyat güncellemeleri için
  sku: string; // stok güncellemeleri için
}

// ─── eBay API yanıt şekilleri ─────────────────────────────────────────────────

interface CreateOfferResponse {
  offerId?: string;
}

interface PublishOfferResponse {
  listingId?: string;
}

// ─── Yardımcılar ───────────────────────────────────────────────────────────────

/** Bir EbayAccount için geçerli token ile EbayClient üretir. Token log'lanmaz. */
async function buildClient(ebayAccountId: string, locale?: string): Promise<EbayClient> {
  const token = await getValidToken(ebayAccountId);
  // 401 alınırsa client onRefresh ile tazelenmiş token'ı yeniden çeksin.
  return new EbayClient(token, undefined, () => getValidToken(ebayAccountId), locale);
}

/** Zorunlu aspect adlarını eBay'in beklediği {name: [value]} şekline çevirir. */
export function buildAspects(
  requiredAspectNames: string[],
  _product: { title: string | null; asin: string }
): Record<string, string[]> {
  const aspects: Record<string, string[]> = {};
  // Zorunlu aspect'ler için doldurulmuş değerimiz yok; "Unbranded"/"Does Not Apply"
  // ile minimum geçerli payload üretilir. Gerçek değerler ileride zenginleştirilebilir.
  for (const name of requiredAspectNames) {
    const lower = name.toLowerCase();
    if (lower === "brand") {
      aspects[name] = ["Unbranded"];
    } else if (lower === "mpn") {
      aspects[name] = ["Does Not Apply"];
    } else {
      aspects[name] = ["Does Not Apply"];
    }
  }
  return aspects;
}

/** Mağazanın pazarının para birimi (EBAY_GB → GBP, EBAY_AU → AUD). */
async function accountCurrency(ebayAccountId: string): Promise<string> {
  const acc = await prisma.ebayAccount.findUnique({
    where: { id: ebayAccountId },
    select: { marketplace: true },
  });
  return resolveEbayMarketplace(acc?.marketplace).currency;
}

/** Listing.lastEbayError alanına hata mesajını yazar (sessiz catch yok). */
async function recordError(listingId: string, message: string): Promise<void> {
  await prisma.listing.update({
    where: { id: listingId },
    data: { lastEbayError: message },
  });
}

// ─── Ana fonksiyon ─────────────────────────────────────────────────────────────

/**
 * Bir Listing kaydını eBay'de yayınlar (3 adımlı zincir).
 *
 * @param ebayAccountId Hedef eBay hesabının ID'si
 * @param listingId     Bizim Prisma Listing kaydımızın ID'si
 * @returns { listingId, offerId, sku } — DB'ye zaten yazılır, çağırana da döner
 *
 * Zincir publishStage'e göre resume edilebilir; her aşama ayrı try/catch içinde
 * çalışır, hata olursa Listing.lastEbayError yazılır ve hata yeniden fırlatılır.
 */
export async function publishListing(
  ebayAccountId: string,
  listingId: string
): Promise<ListingIdentifiers> {
  // 1. Listing + Product + EbayAccount çek
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    include: { product: true, ebayAccount: true },
  });

  if (!listing) {
    throw new Error(`Listing bulunamadı: ${listingId}`);
  }
  if (listing.ebayAccountId !== ebayAccountId) {
    throw new Error(
      `Listing ${listingId} bu eBay hesabına ait değil: ${ebayAccountId}`
    );
  }

  const { product } = listing;

  // 1b. Mağaza bağlantısı kopmuşsa eBay'e hiç gitme — hızlıca, retry harcamadan yeniden-bağlama hatası
  if (listing.ebayAccount.needsReauth) {
    await recordError(listingId, reauthListingError());
    throw new EbayReauthRequiredError();
  }

  // 2. Politikaları doğrula — eksikse fırlat
  const policyCheck = await checkPoliciesValid(ebayAccountId);
  if (policyCheck.reauth) {
    await recordError(listingId, reauthListingError());
    throw new EbayReauthRequiredError();
  }
  if (!policyCheck.valid) {
    const msg = `eBay politikaları eksik: ${policyCheck.missing.join(", ")}`;
    await recordError(listingId, msg);
    throw new Error(msg);
  }

  const policies = await getPolicyIds(ebayAccountId);

  // Mağazanın pazarı + para birimi (multi-market: US/UK/DE/AU). Politikalar ve
  // kategori ağacı hesabın pazarına göre olduğu için pazar da hesaptan gelir.
  const marketplace = resolveEbayMarketplace(listing.ebayAccount.marketplace);

  // 3. Kategori — numaralar PAZARA ÖZGÜ; başlıktan o pazarın ağacında önerilir.
  // Bulunamazsa yanlış kategoriye (ör. telefon) koymak yerine durdur.
  // Rakip eBay başlığı varsa kategori ÖNCE onunla önerilir (alıcıların kelimeleri), yoksa Amazon başlığı.
  const competitor = await loadCompetitorHintsFor(product.asin, product.amazonMarket);
  let categoryId: string | null;
  try {
    categoryId = await suggestCategoryIdFor(product.title ?? "", competitor?.title ?? null, marketplace.key);
  } catch (err) {
    const msg = `kategori önerisi alınamadı: ${err instanceof Error ? err.message : String(err)}`;
    await recordError(listingId, msg);
    throw new Error(msg);
  }
  if (!categoryId) {
    const msg = `Ürün başlığından ${marketplace.name} kategorisi bulunamadı — başlığı kontrol et`;
    await recordError(listingId, msg);
    throw new Error(msg);
  }

  // Kategori için zorunlu aspect'leri çek (aynı pazarın ağacından)
  const requiredAspectNames = await getRequiredAspects(categoryId, marketplace.key);

  // 4. Condition: her durumda "NEW" gönderiyoruz (ayrı kontrol gereksizdi — kaldırıldı).

  const sku = listing.ebaySku ?? `EBAY-${product.asin}`;
  const qty = listing.currentQty;
  const price = listing.currentPrice;

  if (price === null) {
    const msg = `Listing ${listingId} için fiyat (currentPrice) hesaplanmamış`;
    await recordError(listingId, msg);
    throw new Error(msg);
  }

  const client = await buildClient(ebayAccountId, marketplace.locale);
  const stage = listing.publishStage;

  // ── AŞAMA 1: inventory_item ─────────────────────────────────────────────────
  const inventoryDone =
    stage === STAGE_INVENTORY_DONE ||
    stage === STAGE_OFFER_CREATED ||
    stage === STAGE_PUBLISHED;

  if (!inventoryDone) {
    // İçerik: AI başlık/açıklama/item specifics + 3 AI görsel (+ VeRO kontrolü).
    // Görseller üretilirken / AI içerik hazır değilken RetryLaterError → worker sonra tekrarlar.
    let content;
    try {
      content = await prepareListingContent({
        productId: product.id,
        marketplace: marketplace.key,
        categoryId,
        accessToken: await getValidToken(ebayAccountId),
        competitor, // zaten okundu → prepareListingContent tekrar sorgulamaz
      });
    } catch (err) {
      if (err instanceof RetryLaterError) {
        await recordError(listingId, err.message);
        throw err;
      }
      if (err instanceof VeroBlockedError) {
        await prisma.listing.update({
          where: { id: listingId },
          data: { status: "paused", currentQty: 0, lastEbayError: `${VERO_ERROR_PREFIX} ${err.message}` },
        });
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      await recordError(listingId, `içerik hazırlama: ${msg}`);
      throw err;
    }

    try {
      // AI özellikleri + zorunlu olup AI'ın dolduramadığı alanlar için güvenli varsayılan
      const aspects = { ...buildAspects(requiredAspectNames, product), ...content.aspects };
      await client.put(
        `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`,
        {
          availability: {
            shipToLocationAvailability: { quantity: qty },
          },
          condition: "NEW",
          product: {
            title: content.title,
            description: content.description,
            imageUrls: content.imageUrls,
            ...(Object.keys(aspects).length > 0 ? { aspects } : {}),
            // Gerçek marka/MPN/UPC biliniyorsa üst düzeyde de gönder (eBay eşleştirme/arama);
            // bilinmeyen alan HİÇ gönderilmez — uydurma yok (marka var MPN yoksa "Does Not Apply": BrandMPN çifti).
            ...identifierFields(content),
          },
        }
      );

      await prisma.listing.update({
        where: { id: listingId },
        data: {
          ebaySku: sku,
          publishStage: STAGE_INVENTORY_DONE,
          lastEbayError: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordError(listingId, `inventory_item aşaması: ${msg}`);
      throw err;
    }
  }

  // ── AŞAMA 2: offer ──────────────────────────────────────────────────────────
  let offerId = listing.ebayOfferId ?? null;
  const offerDone =
    stage === STAGE_OFFER_CREATED || stage === STAGE_PUBLISHED;

  if (!offerDone && !offerId) {
    try {
      const createResp = await client.post<CreateOfferResponse>(
        `/sell/inventory/v1/offer`,
        {
          sku,
          marketplaceId: marketplace.key,
          format: "FIXED_PRICE",
          availableQuantity: qty,
          categoryId,
          listingPolicies: {
            // Prime ürün → hızlı (2 gün) politika; yoksa/bilinmiyorsa standart (2 gün)
            fulfillmentPolicyId: pickFulfillmentPolicyId(product, policies),
            paymentPolicyId: policies.paymentPolicyId,
            returnPolicyId: policies.returnPolicyId,
          },
          merchantLocationKey: policies.offerLocationKey,
          pricingSummary: {
            price: {
              value: price.toFixed(2),
              currency: marketplace.currency,
            },
          },
        }
      );

      offerId = createResp.offerId ?? null;
      if (!offerId) {
        throw new Error(`Offer ID alınamadı — SKU: ${sku}`);
      }

      await prisma.listing.update({
        where: { id: listingId },
        data: {
          ebayOfferId: offerId,
          publishStage: STAGE_OFFER_CREATED,
          lastEbayError: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordError(listingId, `offer aşaması: ${msg}`);
      throw err;
    }
  }

  if (!offerId) {
    const msg = `Offer ID yok — publish edilemiyor (SKU: ${sku})`;
    await recordError(listingId, msg);
    throw new Error(msg);
  }

  // ── AŞAMA 3: publish ────────────────────────────────────────────────────────
  let marketplaceListingId = listing.ebayListingId ?? null;

  if (stage !== STAGE_PUBLISHED) {
    try {
      const publishResp = await client.post<PublishOfferResponse>(
        `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/publish`,
        {}
      );

      marketplaceListingId = publishResp.listingId ?? null;
      if (!marketplaceListingId) {
        throw new Error(`Listing ID alınamadı — offerId: ${offerId}`);
      }

      await prisma.listing.update({
        where: { id: listingId },
        data: {
          ebayListingId: marketplaceListingId,
          publishStage: STAGE_PUBLISHED,
          status: "active",
          lastEbayError: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("BrandMPN") || msg.includes("MPN has an invalid value")) {
        // Takılı ilan inventory_item'ı bir daha yazmaz → hep aynı hatayı alır. Başa al: sonraki deneme
        // inventory_item'ı (düzeltilmiş marka/MPN ile) yeniden yazar, mevcut offer'ı (ebayOfferId) kullanıp publish eder.
        await prisma.listing.update({
          where: { id: listingId },
          data: { publishStage: STAGE_PENDING_PUBLISH, lastEbayError: `publish aşaması: ${msg}` },
        });
      } else {
        await recordError(listingId, `publish aşaması: ${msg}`);
      }
      throw err;
    }
  }

  if (!marketplaceListingId) {
    const msg = `Listing ID yok — publish tamamlanamadı (offerId: ${offerId})`;
    await recordError(listingId, msg);
    throw new Error(msg);
  }

  return { listingId: marketplaceListingId, offerId, sku };
}

// ─── Listing durdurma / açma / güncelleme ──────────────────────────────────────

/**
 * SKU'nun stoğunu sıfırlar (oversell koruması). bulk_update_price_quantity bazen detaysız HTTP 400 döner
 * ama stok yine de 0 olur → hata gelirse inventory_item okunur; qty 0 ise başarı sayılır, değilse İLK hata fırlar.
 */
async function zeroStock(client: EbayClient, sku: string): Promise<void> {
  try {
    await client.post(`/sell/inventory/v1/bulk_update_price_quantity`, {
      requests: [{ sku, shipToLocationAvailability: { quantity: 0 } }],
    });
  } catch (err) {
    let qty: number | undefined;
    try {
      const item = await client.get<{ availability?: { shipToLocationAvailability?: { quantity?: number } } }>(
        `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`
      );
      qty = item.availability?.shipToLocationAvailability?.quantity;
    } catch {
      throw err; // doğrulanamadı → ilk hata
    }
    if (qty !== 0) throw err;
    console.warn(`[stok sıfırlama] bulk_update hata verdi ama stok 0 doğrulandı (sku: ${sku})`);
  }
}

/**
 * Listing'i durdur (qty 0). Silmez — sadece stoğu sıfırlar.
 * bulk_update_price_quantity SKU alır — listingId ile çağrılmamalı.
 */
export async function pauseListing(
  ebayAccountId: string,
  sku: string
): Promise<void> {
  const client = await buildClient(ebayAccountId);
  await zeroStock(client, sku);
}

/**
 * Listing'i KALICI olarak sonlandır (withdraw). Silmeden önce çağrılır.
 *
 * Akış (oversell güvenli sıralama):
 *   1. SKU varsa önce qty 0 (bulk_update_price_quantity) → ürün anında satın
 *      alınamaz hale gelir. withdraw başarısız olsa bile satılamaz.
 *   2. offerId varsa offer/{offerId}/withdraw → marketplace listingi sonlanır.
 *
 * withdraw idempotenttir; offer zaten geri çekilmişse eBay hata dönebilir,
 * ama qty 0 adımı zaten oversell'i kapatmıştır.
 * Stok adımı başarısız olsa bile offerId varsa withdraw yine denenir (ilan sonlanırsa satılamaz → başarı);
 * offerId yoksa ya da withdraw da başarısızsa stok hatası fırlar.
 */
export async function endListing(
  ebayAccountId: string,
  sku: string | null,
  offerId: string | null
): Promise<void> {
  const client = await buildClient(ebayAccountId);

  // 1. Önce stoğu sıfırla — satın alınamaz hale getir (oversell kapanır).
  let stockError: unknown = null;
  if (sku) {
    try {
      await zeroStock(client, sku);
    } catch (err) {
      if (!offerId) throw err; // withdraw ile kurtarılamaz
      stockError = err;
    }
  }

  // 2. Offer'ı geri çek — marketplace ilanı sonlanır.
  if (offerId) {
    try {
      await client.post(`/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/withdraw`, {});
    } catch (err) {
      throw stockError ?? err;
    }
    if (stockError) console.warn(`[ilan sonlandırma] stok sıfırlanamadı ama withdraw başarılı (sku: ${sku})`);
  }
}

/**
 * Listing'i yeniden aktif et.
 * Çağırandan ÖNCE fiyat yeniden hesaplanmış olmalı (CLAUDE.md Bölüm 4).
 * SKU ile stok açılır, offerId ile fiyat güncellenir.
 */
export async function resumeListing(
  ebayAccountId: string,
  sku: string,
  offerId: string,
  qty: number,
  price: number
): Promise<void> {
  await updatePriceAndQty(ebayAccountId, sku, offerId, price, qty);
}

/**
 * Fiyat ve adedi tek çağrıda güncelle.
 * SKU → stok (shipToLocationAvailability)
 * offerId → fiyat (offers[].offerId)
 */
export async function updatePriceAndQty(
  ebayAccountId: string,
  sku: string,
  offerId: string,
  price: number,
  qty: number,
  currency?: string
): Promise<void> {
  const client = await buildClient(ebayAccountId);
  // Para birimi verilmezse mağazanın pazarından (UK'ye USD gitmesin)
  const priceCurrency = currency ?? (await accountCurrency(ebayAccountId));

  await client.post(`/sell/inventory/v1/bulk_update_price_quantity`, {
    requests: [
      {
        sku,
        shipToLocationAvailability: { quantity: qty },
        offers: [
          {
            availableQuantity: qty,
            offerId,
            price: {
              currency: priceCurrency,
              value: price.toFixed(2),
            },
          },
        ],
      },
    ],
  });
}
