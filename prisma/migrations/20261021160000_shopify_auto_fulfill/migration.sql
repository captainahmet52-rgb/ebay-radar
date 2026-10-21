-- Shopify otomatik sipariş (CJ) — tamamen additive; otomatik sipariş varsayılan KAPALI

ALTER TABLE "ShopifyAccount" ADD COLUMN "autoFulfillEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ShopifyAccount" ADD COLUMN "autoFulfillEnabledAt" TIMESTAMP(3);

ALTER TABLE "ShopifyOrder" ADD COLUMN "autoFulfillStatus" TEXT;
ALTER TABLE "ShopifyOrder" ADD COLUMN "autoFulfillError" TEXT;
ALTER TABLE "ShopifyOrder" ADD COLUMN "autoFulfillAttemptAt" TIMESTAMP(3);
ALTER TABLE "ShopifyOrder" ADD COLUMN "cjOrderId" TEXT;
ALTER TABLE "ShopifyOrder" ADD COLUMN "cjOrderAttempt" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ShopifyOrder" ADD COLUMN "fulfillChargedUsd" DOUBLE PRECISION;
ALTER TABLE "ShopifyOrder" ADD COLUMN "trackingNumber" TEXT;
ALTER TABLE "ShopifyOrder" ADD COLUMN "trackingCompany" TEXT;

CREATE INDEX "ShopifyOrder_autoFulfillStatus_idx" ON "ShopifyOrder"("autoFulfillStatus");
