-- AlterTable
ALTER TABLE "EbayAccount" ADD COLUMN     "adCampaignId" TEXT,
ADD COLUMN     "adRatePct" DOUBLE PRECISION NOT NULL DEFAULT 4,
ADD COLUMN     "adsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "adsSyncedAt" TIMESTAMP(3),
ADD COLUMN     "autoIncreaseEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoIncreaseEveryDays" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "autoIncreaseLastAt" TIMESTAMP(3),
ADD COLUMN     "autoIncreaseMax" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "autoIncreaseMode" TEXT NOT NULL DEFAULT 'add',
ADD COLUMN     "autoIncreaseValue" DOUBLE PRECISION NOT NULL DEFAULT 5,
ADD COLUMN     "casesSyncedAt" TIMESTAMP(3),
ADD COLUMN     "ebayFreeListings" INTEGER,
ADD COLUMN     "ebayPriceMax" DOUBLE PRECISION,
ADD COLUMN     "ebayPriceMin" DOUBLE PRECISION,
ADD COLUMN     "ebayStoreTier" TEXT,
ADD COLUMN     "healthCheckedAt" TIMESTAMP(3),
ADD COLUMN     "healthMetrics" JSONB,
ADD COLUMN     "oauthScopeVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "priorityKeyword" TEXT,
ADD COLUMN     "priorityUntil" TIMESTAMP(3),
ADD COLUMN     "rotationLastResult" TEXT,
ADD COLUMN     "rotationLastRunAt" TIMESTAMP(3),
ADD COLUMN     "rotationMinAgeDays" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "rotationPerDay" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sellerLevel" TEXT,
ADD COLUMN     "shieldMode" TEXT NOT NULL DEFAULT 'normal',
ADD COLUMN     "shieldReason" TEXT,
ADD COLUMN     "storeTierCheckedAt" TIMESTAMP(3),
ADD COLUMN     "uploadApprovalMode" TEXT NOT NULL DEFAULT 'auto',
ADD COLUMN     "uploadCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "uploadPriceStrategy" TEXT NOT NULL DEFAULT 'mixed';

-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "ctrPct" DOUBLE PRECISION,
ADD COLUMN     "doctorAction" TEXT,
ADD COLUMN     "doctorAt" TIMESTAMP(3),
ADD COLUMN     "doctorRound" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "endedAt" TIMESTAMP(3),
ADD COLUMN     "endedReason" TEXT,
ADD COLUMN     "impressions30d" INTEGER,
ADD COLUMN     "sales30d" INTEGER,
ADD COLUMN     "trafficAt" TIMESTAMP(3),
ADD COLUMN     "views30d" INTEGER,
ADD COLUMN     "watchCount" INTEGER;

-- CreateTable
CREATE TABLE "ListingEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ebayAccountId" TEXT NOT NULL,
    "listingId" TEXT,
    "productId" TEXT,
    "type" TEXT NOT NULL,
    "oldValue" DOUBLE PRECISION,
    "newValue" DOUBLE PRECISION,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EbayCase" (
    "id" TEXT NOT NULL,
    "ebayAccountId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "itemId" TEXT,
    "orderId" TEXT,
    "buyer" TEXT,
    "status" TEXT,
    "respondBy" TIMESTAMP(3),
    "amount" DOUBLE PRECISION,
    "currency" TEXT,
    "openedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EbayCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ListingEvent_userId_createdAt_idx" ON "ListingEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ListingEvent_ebayAccountId_type_createdAt_idx" ON "ListingEvent"("ebayAccountId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "EbayCase_ebayAccountId_closedAt_respondBy_idx" ON "EbayCase"("ebayAccountId", "closedAt", "respondBy");

-- CreateIndex
CREATE UNIQUE INDEX "EbayCase_ebayAccountId_kind_externalId_key" ON "EbayCase"("ebayAccountId", "kind", "externalId");

-- CreateIndex
CREATE INDEX "Listing_ebayAccountId_status_createdAt_idx" ON "Listing"("ebayAccountId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DepotProduct_status_category_idx" ON "DepotProduct"("status", "category");

-- AddForeignKey
ALTER TABLE "ListingEvent" ADD CONSTRAINT "ListingEvent_ebayAccountId_fkey" FOREIGN KEY ("ebayAccountId") REFERENCES "EbayAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EbayCase" ADD CONSTRAINT "EbayCase_ebayAccountId_fkey" FOREIGN KEY ("ebayAccountId") REFERENCES "EbayAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

