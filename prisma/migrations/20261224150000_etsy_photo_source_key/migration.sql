ALTER TABLE "EtsyPhotoProduct" ADD COLUMN "sourceKey" TEXT;
CREATE UNIQUE INDEX "EtsyPhotoProduct_etsyStoreId_sourceKey_key" ON "EtsyPhotoProduct"("etsyStoreId", "sourceKey");
