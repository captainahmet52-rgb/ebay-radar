// shopify-update-listing worker — Shopify Admin API ile fiyat/stok senkronu.
// amazon-update-listing'in Shopify karşılığı. Ortak depo deseni: AliExpress
// taraması (amazon-poll-product) fiyat/stok değişimi görünce bu kuyruğa da
// job bırakır; ürün hangi kanala yüklüyse orada güncellenir.
import { Worker, Job } from "bullmq";
import type { ConnectionOptions } from "bullmq";
import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";
import {
  createShopifyProduct,
  updateShopifyListing,
  setShopifyProductStatus,
} from "@/lib/shopify/products";
import { ensureProductMedia } from "@/lib/ugc-video/product-media";
import { ensureProductCopy } from "@/lib/shopify/product-copy";
import { pauseAdsForListing, resumeAdsForListing } from "@/lib/meta/listing-ads";
import type { ShopifyUpdateListingJobData } from "@/lib/queues";

async function processShopifyUpdateListing(job: Job<ShopifyUpdateListingJobData>): Promise<void> {
  const { listingId, price, qty, pause } = job.data;

  const listing = await prisma.shopifyListing.findUnique({
    where: { id: listingId },
    include: { shopifyAccount: true, product: true },
  });

  if (!listing) throw new Error(`ShopifyListing bulunamadı: ${listingId}`);
  if (listing.status === "ended") {
    job.log(`Listing sonlandırılmış — atlandı: ${listingId}`);
    return;
  }
  if (!listing.shopifyAccount.accessTokenEncrypted) {
    job.log(`Hesabın access token'ı yok — atlandı: ${listingId}`);
    return;
  }

  const shopDomain = listing.shopifyAccount.shopDomain;
  const token = decryptToken(listing.shopifyAccount.accessTokenEncrypted);

  try {
    if (!listing.shopifyProductId || !listing.shopifyVariantId || !listing.inventoryItemId) {
      // İlk yükleme: AI görsel seti (3 profesyonel görsel, ortak depoda önbellekli —
      // ürün başına BİR KEZ üretilir). FAL_KEY yoksa/patlar ise orijinal AliExpress
      // görseliyle devam edilir. NOT: video BU AKIŞTA YOK — video, kullanıcının
      // UGC Video panelinden kendi kredisiyle ürettiği AYRI bir üründür (sahibin kuralı).
      job.log("AI ürün görselleri hazırlanıyor (önbellekten ya da üretimle)…");
      const media = await ensureProductMedia(listing.productId).catch(() => ({
        imageUrls: listing.product.imageUrl ? [listing.product.imageUrl] : [],
      }));

      // AI ürün metni (başlık/açıklama/SEO — ortak depoda önbellekli). Üretilemezse
      // temizlenmiş tedarikçi başlığıyla devam edilir; yükleme durmaz.
      const copy = await ensureProductCopy(listing.productId, (m) => void job.log(m));

      const ids = await createShopifyProduct(shopDomain, token, {
        ...copy,
        imageUrls: media.imageUrls,
        price,
        qty,
      });
      await prisma.shopifyListing.update({
        where: { id: listingId },
        data: {
          shopifyProductId: ids.productId,
          shopifyVariantId: ids.variantId,
          inventoryItemId: ids.inventoryItemId,
          salePrice: price,
          currentQty: qty,
          status: "active",
          lastError: ids.publishError ?? null,
        },
      });
      if (ids.publishError) job.log(ids.publishError);
      job.log(`Oluşturuldu: listing=${listingId} | ${ids.productId} | $${price.toFixed(2)} | Qty=${qty}`);
      return;
    }

    const ids = {
      productId: listing.shopifyProductId,
      variantId: listing.shopifyVariantId,
      inventoryItemId: listing.inventoryItemId,
    };

    if (pause) {
      // Oversell koruması: vitrinden kaldır + adet 0
      await setShopifyProductStatus(shopDomain, token, ids.productId, "DRAFT");
      await updateShopifyListing(shopDomain, token, ids, price, 0);
      await prisma.shopifyListing.update({
        where: { id: listingId },
        data: { currentQty: 0, status: "paused", pausedSince: listing.pausedSince ?? new Date(), lastError: null },
      });
      job.log(`Duraklatıldı (DRAFT + qty 0): listing=${listingId}`);
      // Vitrinden kalkan ürüne reklam parası yanmasın
      await pauseAdsForListing(listingId, (m) => void job.log(m));
      return;
    }

    // Normal senkron: fiyat + adet; ürün duraklatılmışsa yeniden vitrine aç
    const wasPaused = listing.status === "paused";
    const nowPaused = qty === 0;
    if (wasPaused) {
      await setShopifyProductStatus(shopDomain, token, ids.productId, "ACTIVE");
    }
    await updateShopifyListing(shopDomain, token, ids, price, qty);
    await prisma.shopifyListing.update({
      where: { id: listingId },
      data: {
        salePrice: price,
        currentQty: qty,
        status: nowPaused ? "paused" : "active",
        pausedSince: nowPaused ? (listing.pausedSince ?? new Date()) : null,
        lastError: null,
      },
    });
    job.log(`Güncellendi: listing=${listingId} | $${price.toFixed(2)} | Qty=${qty}`);
    const adLog = (m: string) => void job.log(m);
    if (nowPaused) await pauseAdsForListing(listingId, adLog);
    else if (wasPaused) await resumeAdsForListing(listingId, adLog);
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await prisma.shopifyListing
      .update({ where: { id: listingId }, data: { lastError: errMsg } })
      .catch(() => {});
    throw err; // BullMQ retry (geçici hatalar için)
  }
}

export function createShopifyUpdateListingWorker(connection: ConnectionOptions): Worker {
  const worker = new Worker<ShopifyUpdateListingJobData>(
    "shopify-update-listing",
    processShopifyUpdateListing,
    {
      connection,
      concurrency: 4,
      // Shopify GraphQL maliyet limiti koruması
      limiter: { max: 4, duration: 1000 },
    }
  );

  worker.on("completed", (job) => {
    console.log(`[shopify-update-listing] ✓ ${job.id} | ${job.data.listingId}`);
  });
  worker.on("failed", (job, err) => {
    console.error(`[shopify-update-listing] ✗ ${job?.id} | ${err.message}`);
  });
  worker.on("error", (err) => console.error("[shopify-update-listing] worker hatası:", err));

  return worker;
}
