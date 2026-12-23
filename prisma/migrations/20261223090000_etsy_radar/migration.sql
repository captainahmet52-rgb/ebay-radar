CREATE TABLE "EtsyRadarListing" (
  "listingId" TEXT NOT NULL, "category" TEXT NOT NULL, "subCategory" TEXT NOT NULL,
  "title" TEXT NOT NULL, "price" DOUBLE PRECISION, "currency" TEXT, "imageUrl" TEXT,
  "shopName" TEXT NOT NULL, "rating" DOUBLE PRECISION, "reviewCount" INTEGER,
  "bestseller" BOOLEAN NOT NULL DEFAULT false, "popular" BOOLEAN NOT NULL DEFAULT false,
  "searchCount" INTEGER NOT NULL DEFAULT 1, "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "isAd" BOOLEAN NOT NULL DEFAULT false,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "EtsyRadarListing_pkey" PRIMARY KEY ("listingId")
);
CREATE INDEX "EtsyRadarListing_category_subCategory_lastSeenAt_idx"
  ON "EtsyRadarListing"("category", "subCategory", "lastSeenAt");
CREATE INDEX "EtsyRadarListing_shopName_idx" ON "EtsyRadarListing"("shopName");
CREATE INDEX "EtsyRadarListing_category_score_idx" ON "EtsyRadarListing"("category", "score");
CREATE INDEX "EtsyRadarListing_category_reviewCount_idx" ON "EtsyRadarListing"("category", "reviewCount");
CREATE INDEX "EtsyRadarListing_category_searchCount_idx" ON "EtsyRadarListing"("category", "searchCount");
CREATE INDEX "EtsyRadarListing_category_firstSeenAt_idx" ON "EtsyRadarListing"("category", "firstSeenAt");
CREATE TABLE "EtsyRadarShop" (
  "shopName" TEXT NOT NULL, "totalSales" INTEGER, "rating" DOUBLE PRECISION,
  "reviewCount" INTEGER, "location" TEXT, "openedYear" INTEGER, "dailySales" DOUBLE PRECISION,
  "youngFast" BOOLEAN NOT NULL DEFAULT false,
  "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "EtsyRadarShop_pkey" PRIMARY KEY ("shopName")
);
CREATE INDEX "EtsyRadarShop_dailySales_idx" ON "EtsyRadarShop"("dailySales");
CREATE INDEX "EtsyRadarShop_totalSales_idx" ON "EtsyRadarShop"("totalSales");
CREATE INDEX "EtsyRadarShop_discoveredAt_idx" ON "EtsyRadarShop"("discoveredAt");
CREATE TABLE "EtsyRadarShopCategory" (
  "shopName" TEXT NOT NULL, "category" TEXT NOT NULL,
  CONSTRAINT "EtsyRadarShopCategory_pkey" PRIMARY KEY ("shopName", "category"),
  CONSTRAINT "EtsyRadarShopCategory_shopName_fkey" FOREIGN KEY ("shopName")
    REFERENCES "EtsyRadarShop"("shopName") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "EtsyRadarShopCategory_category_idx" ON "EtsyRadarShopCategory"("category");
CREATE TABLE "EtsyRadarShopDay" (
  "id" TEXT NOT NULL, "shopName" TEXT NOT NULL, "day" TEXT NOT NULL, "totalSales" INTEGER NOT NULL,
  CONSTRAINT "EtsyRadarShopDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EtsyRadarShopDay_shopName_day_key" ON "EtsyRadarShopDay"("shopName", "day");
CREATE INDEX "EtsyRadarShopDay_shopName_day_idx" ON "EtsyRadarShopDay"("shopName", "day");
