// Shopify ürün işlemleri (Admin GraphQL, sürüm client.ts'te).
//
// NOT (doğrulama): Bu modül SHOPIFY_APP_KEY/SECRET bağlanıp gerçek bir mağazayla
// test edilene kadar canlıda ÇALIŞTIRILMAMIŞTIR — GraphQL şemaları Shopify
// dokümantasyonuna göre yazıldı; ilk gerçek bağlantıda loglar izlenmeli.
//
// Akış:
//   create: productCreate (varsayılan varyantla) → productVariantsBulkUpdate
//           (fiyat + stok takibi) → inventorySetQuantities (adet) →
//           productCreateMedia (görsel, best-effort) → publishablePublish
//           (API ile oluşan ürün HİÇBİR satış kanalında görünmez — yayınlanmalı)
//   update: fiyat/adet değişimi
//   pause : ürün DRAFT'a çekilir + adet 0 (vitrinden kalkar, oversell imkansız)

import { shopifyGraphql } from "./client";
import type { ShopifyCopyFields } from "./product-copy";

export interface ShopifyProductIds {
  productId: string;
  variantId: string;
  inventoryItemId: string;
  /** Ürün oluştu ama satış kanalına yayınlanamadı (vitrinde görünmez) */
  publishError?: string;
}

interface UserError {
  field?: string[] | null;
  message: string;
}

function assertNoUserErrors(prefix: string, errors: UserError[] | undefined | null): void {
  if (errors && errors.length > 0) {
    throw new Error(`${prefix}: ${errors.map((e) => e.message).join("; ").slice(0, 300)}`);
  }
}

/** Mağazanın birincil lokasyonu (stok adetleri lokasyon başına yazılır). */
async function getPrimaryLocationId(shopDomain: string, token: string): Promise<string> {
  const data = await shopifyGraphql<{
    locations: { nodes: Array<{ id: string }> };
  }>(shopDomain, token, `{ locations(first: 1) { nodes { id } } }`);

  const id = data.locations.nodes[0]?.id;
  if (!id) throw new Error("Shopify lokasyonu bulunamadı (mağazada en az 1 lokasyon olmalı)");
  return id;
}

async function setInventoryQuantity(
  shopDomain: string,
  token: string,
  inventoryItemId: string,
  qty: number
): Promise<void> {
  const locationId = await getPrimaryLocationId(shopDomain, token);
  const data = await shopifyGraphql<{
    inventorySetQuantities: { userErrors: UserError[] };
  }>(
    shopDomain,
    token,
    `mutation($input: InventorySetQuantitiesInput!) {
      inventorySetQuantities(input: $input) { userErrors { field message } }
    }`,
    {
      input: {
        reason: "correction",
        name: "available",
        ignoreCompareQuantity: true,
        quantities: [{ inventoryItemId, locationId, quantity: qty }],
      },
    }
  );
  assertNoUserErrors("inventorySetQuantities", data.inventorySetQuantities.userErrors);
}

async function setVariantPrice(
  shopDomain: string,
  token: string,
  productId: string,
  variantId: string,
  price: number
): Promise<void> {
  const data = await shopifyGraphql<{
    productVariantsBulkUpdate: { userErrors: UserError[] };
  }>(
    shopDomain,
    token,
    `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) {
        userErrors { field message }
      }
    }`,
    {
      productId,
      variants: [{ id: variantId, price: price.toFixed(2), inventoryItem: { tracked: true } }],
    }
  );
  assertNoUserErrors("productVariantsBulkUpdate", data.productVariantsBulkUpdate.userErrors);
}

/** Yeni ürün oluşturur; varsayılan varyanta fiyat + stok yazar, görselleri ekler.
 *  imageUrls: AI medya seti (3 görsel) veya tek orijinal görsel — hepsi tek çağrıda.
 *  Metin alanları (açıklama/SEO/etiket) AI metni yoksa gönderilmez. */
export async function createShopifyProduct(
  shopDomain: string,
  token: string,
  input: ShopifyCopyFields & { imageUrls?: string[]; price: number; qty: number }
): Promise<ShopifyProductIds> {
  const productInput = {
    title: input.title,
    status: "ACTIVE",
    ...(input.descriptionHtml ? { descriptionHtml: input.descriptionHtml } : {}),
    ...(input.seo ? { seo: input.seo } : {}),
    ...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
    ...(input.productType ? { productType: input.productType } : {}),
  };
  const created = await shopifyGraphql<{
    productCreate: {
      product: {
        id: string;
        variants: { nodes: Array<{ id: string; inventoryItem: { id: string } }> };
      } | null;
      userErrors: UserError[];
    };
  }>(
    shopDomain,
    token,
    `mutation($product: ProductCreateInput!) {
      productCreate(product: $product) {
        product {
          id
          variants(first: 1) { nodes { id inventoryItem { id } } }
        }
        userErrors { field message }
      }
    }`,
    { product: productInput }
  );
  assertNoUserErrors("productCreate", created.productCreate.userErrors);

  const product = created.productCreate.product;
  const variant = product?.variants.nodes[0];
  if (!product || !variant) throw new Error("productCreate: ürün/varyant dönmedi");

  await setVariantPrice(shopDomain, token, product.id, variant.id, input.price);
  await setInventoryQuantity(shopDomain, token, variant.inventoryItem.id, input.qty);

  // Görseller best-effort — görsel eklenemedi diye yükleme FAIL olmaz
  const images = (input.imageUrls ?? []).filter(Boolean).slice(0, 5);
  if (images.length > 0) {
    try {
      const media = await shopifyGraphql<{
        productCreateMedia: { mediaUserErrors: UserError[] };
      }>(
        shopDomain,
        token,
        `mutation($productId: ID!, $media: [CreateMediaInput!]!) {
          productCreateMedia(productId: $productId, media: $media) {
            mediaUserErrors { field message }
          }
        }`,
        {
          productId: product.id,
          media: images.map((url) => ({ originalSource: url, mediaContentType: "IMAGE" })),
        }
      );
      assertNoUserErrors("productCreateMedia", media.productCreateMedia.mediaUserErrors);
    } catch (err) {
      console.warn("[shopify] görsel eklenemedi (ürün yine de oluştu):", err instanceof Error ? err.message : err);
    }
  }

  // Yayın best-effort: ürün oluştu, ID'ler mutlaka kaydedilmeli (throw → retry →
  // mükerrer ürün). Başarısızlık publishError ile listing.lastError'a düşer.
  let publishError: string | undefined;
  try {
    await publishToSalesChannels(shopDomain, token, product.id);
  } catch (err) {
    publishError = `Satış kanalına yayınlanamadı (vitrinde görünmez): ${err instanceof Error ? err.message : String(err)}`;
    console.warn(`[shopify] ${publishError}`);
  }

  return {
    productId: product.id,
    variantId: variant.id,
    inventoryItemId: variant.inventoryItem.id,
    publishError,
  };
}

/**
 * Ürünü mağazanın satış kanallarına (Online Store, Shop, Facebook & Instagram…)
 * yayınlar — admin'deki "tüm satış kanallarında yayınla" karşılığı. Yalnız kanal
 * (APP) katalogları; pazar/B2B katalogları mağaza sahibinin ayarı, dokunulmaz.
 */
async function publishToSalesChannels(shopDomain: string, token: string, productId: string): Promise<void> {
  const data = await shopifyGraphql<{ publications: { nodes: Array<{ id: string }> } }>(
    shopDomain,
    token,
    `{ publications(first: 25, catalogType: APP) { nodes { id } } }`
  );
  const input = data.publications.nodes.map((p) => ({ publicationId: p.id }));
  if (input.length === 0) throw new Error("mağazada satış kanalı yok");

  const res = await shopifyGraphql<{ publishablePublish: { userErrors: UserError[] } }>(
    shopDomain,
    token,
    `mutation($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`,
    { id: productId, input }
  );
  assertNoUserErrors("publishablePublish", res.publishablePublish.userErrors);
}

/**
 * AI ürün videosunu Shopify'a yükler (staged upload → productCreateMedia VIDEO).
 * Best-effort: patlarsa ürün videosuz kalır, yükleme FAIL olmaz.
 */
export async function attachProductVideo(
  shopDomain: string,
  token: string,
  productId: string,
  videoUrl: string
): Promise<void> {
  // 1. Videoyu indir (fal CDN)
  const res = await fetch(videoUrl, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Video kaynağı ${res.status} döndü`);
  const bytes = Buffer.from(await res.arrayBuffer());

  // 2. Staged upload hedefi al
  const staged = await shopifyGraphql<{
    stagedUploadsCreate: {
      stagedTargets: Array<{
        url: string;
        resourceUrl: string;
        parameters: Array<{ name: string; value: string }>;
      }>;
      userErrors: UserError[];
    };
  }>(
    shopDomain,
    token,
    `mutation($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }`,
    {
      input: [
        {
          resource: "VIDEO",
          filename: "product-video.mp4",
          mimeType: "video/mp4",
          fileSize: String(bytes.length),
          httpMethod: "POST",
        },
      ],
    }
  );
  assertNoUserErrors("stagedUploadsCreate", staged.stagedUploadsCreate.userErrors);
  const target = staged.stagedUploadsCreate.stagedTargets[0];
  if (!target) throw new Error("stagedUploadsCreate hedef dönmedi");

  // 3. Dosyayı hedefe POST et (parametreler + dosya, multipart)
  const form = new FormData();
  for (const p of target.parameters) form.append(p.name, p.value);
  form.append("file", new File([new Uint8Array(bytes)], "product-video.mp4", { type: "video/mp4" }));
  const up = await fetch(target.url, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(180_000),
  });
  if (!up.ok) throw new Error(`Staged upload ${up.status} döndü`);

  // 4. Videoyu ürüne bağla
  const media = await shopifyGraphql<{
    productCreateMedia: { mediaUserErrors: UserError[] };
  }>(
    shopDomain,
    token,
    `mutation($productId: ID!, $media: [CreateMediaInput!]!) {
      productCreateMedia(productId: $productId, media: $media) {
        mediaUserErrors { field message }
      }
    }`,
    {
      productId,
      media: [{ originalSource: target.resourceUrl, mediaContentType: "VIDEO" }],
    }
  );
  assertNoUserErrors("productCreateMedia(video)", media.productCreateMedia.mediaUserErrors);
}

/** Mevcut listelemenin fiyat + adedini günceller. */
export async function updateShopifyListing(
  shopDomain: string,
  token: string,
  ids: ShopifyProductIds,
  price: number,
  qty: number
): Promise<void> {
  await setVariantPrice(shopDomain, token, ids.productId, ids.variantId, price);
  await setInventoryQuantity(shopDomain, token, ids.inventoryItemId, qty);
}

/**
 * Ürünü vitrine açar/kapatır. Pause = DRAFT + adet 0 (oversell imkansız).
 * ARCHIVED: uzun süre stoksuz kalan ürün (mağaza panelinde arşive gider).
 */
export async function setShopifyProductStatus(
  shopDomain: string,
  token: string,
  productId: string,
  status: "ACTIVE" | "DRAFT" | "ARCHIVED"
): Promise<void> {
  const data = await shopifyGraphql<{
    productUpdate: { userErrors: UserError[] };
  }>(
    shopDomain,
    token,
    `mutation($input: ProductInput!) {
      productUpdate(input: $input) { userErrors { field message } }
    }`,
    { input: { id: productId, status } }
  );
  assertNoUserErrors("productUpdate", data.productUpdate.userErrors);
}
