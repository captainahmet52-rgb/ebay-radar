ALTER TABLE "EtsyRadarShop" ADD COLUMN "yearSales" INTEGER;
ALTER TABLE "EtsyRadarShop" ADD COLUMN "checkedAt" TIMESTAMP(3);
CREATE INDEX "EtsyRadarShop_yearSales_idx" ON "EtsyRadarShop"("yearSales");
CREATE INDEX "EtsyRadarShop_checkedAt_idx" ON "EtsyRadarShop"("checkedAt");
