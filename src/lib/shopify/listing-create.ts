// Depo ürününü bir Shopify mağazasına yükleme kaydı — elle yükleme (api/shopify/upload)
// ve otomatik ürün akışı (worker/jobs/shopify-auto-upload) AYNI yoldan geçer.
// DB'ye listing yazılır; gerçek Shopify ürünü shopify-update-listing worker'ında
// asenkron oluşturulur (AI metin + görsel + satış kanalına yayın orada).
//
// Hesap sahipliği / erişim / paket limiti kontrolleri ÇAĞIRANDA yapılır.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { shopifyUpdateListingQueue } from "@/lib/queues";
import { calculateShopifyPrice } from "@/lib/shopify/pricing";
import { determineAmazonQty, type AliStockStatus } from "@/lib/amazon-repricer";

export interface DepotProductForListing {
  id: string;
  aliCostUsd: number;
  aliShippingUsd: number;
  aliStockStatus: string;
  aliStockQty: number | null;
}

export type CreateListingResult =
  | { ok: true; listingId: string; salePrice: number; qty: number; estimatedProfitUsd: number }
  | { ok: false; reason: "out_of_stock" | "duplicate" };

export async function createShopifyListingFromDepot(params: {
  userId: string;
  accountId: string;
  product: DepotProductForListing;
  source: "manual" | "auto";
}): Promise<CreateListingResult> {
  const { userId, accountId, product, source } = params;

  const pricing = calculateShopifyPrice(product.aliCostUsd, product.aliShippingUsd);
  const qty = determineAmazonQty(product.aliStockStatus as AliStockStatus, product.aliStockQty);
  if (qty === 0) return { ok: false, reason: "out_of_stock" };

  let listingId: string;
  try {
    const listing = await prisma.shopifyListing.create({
      data: {
        userId,
        shopifyAccountId: accountId,
        productId: product.id,
        salePrice: pricing.salePrice,
        currentQty: qty,
        status: "active",
        source,
      },
      select: { id: true },
    });
    listingId = listing.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, reason: "duplicate" };
    }
    throw err;
  }

  try {
    await shopifyUpdateListingQueue.add(
      "shopify-update-listing",
      { listingId, price: pricing.salePrice, qty },
      { jobId: `shopify-create-listing-${listingId}` }
    );
  } catch (err) {
    // Kuyruğa girmeyen kayıt Shopify'a hiç gitmez ama limiti yer ve ürünü bir daha
    // aday yapmazdı — geri alınır, çağıran tekrar deneyebilir
    await prisma.shopifyListing.delete({ where: { id: listingId } }).catch(() => {});
    throw err;
  }

  return { ok: true, listingId, salePrice: pricing.salePrice, qty, estimatedProfitUsd: pricing.estimatedProfitUsd };
}
