-- Shopify stok sorunu yönetimi (tamamen additive, hepsi nullable)

ALTER TABLE "MetaCampaign" ADD COLUMN "autoPausedReason" TEXT;

ALTER TABLE "ShopifyListing" ADD COLUMN "pausedSince" TIMESTAMP(3);

ALTER TABLE "ShopifyOrder" ADD COLUMN "stockIssueStatus" TEXT;
ALTER TABLE "ShopifyOrder" ADD COLUMN "stockIssueDeadline" TIMESTAMP(3);
ALTER TABLE "ShopifyOrder" ADD COLUMN "stockIssueError" TEXT;

CREATE INDEX "ShopifyOrder_stockIssueStatus_idx" ON "ShopifyOrder"("stockIssueStatus");
