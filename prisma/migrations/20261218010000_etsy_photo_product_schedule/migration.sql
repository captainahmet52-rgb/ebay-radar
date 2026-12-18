ALTER TABLE "EtsyPhotoProduct" ADD COLUMN "scheduledAt" TIMESTAMP(3);

CREATE INDEX "EtsyPhotoProduct_etsyStoreId_scheduledAt_idx" ON "EtsyPhotoProduct"("etsyStoreId", "scheduledAt");
