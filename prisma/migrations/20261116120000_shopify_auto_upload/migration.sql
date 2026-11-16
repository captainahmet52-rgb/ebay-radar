-- Otomatik ürün akışı: depodaki uygun ürünler satıcının kurallarıyla mağazaya kendiliğinden yüklenir.

ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadDailyLimit" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadMinOrders" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadMinRating" DOUBLE PRECISION NOT NULL DEFAULT 4.5;
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadMaxCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 30;
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadLastRunAt" TIMESTAMP(3);
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoUploadLastResult" TEXT;

ALTER TABLE "ShopifyListing" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
CREATE INDEX "ShopifyListing_shopifyAccountId_source_createdAt_idx" ON "ShopifyListing"("shopifyAccountId", "source", "createdAt");
