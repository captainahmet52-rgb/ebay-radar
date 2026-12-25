-- AlterTable
ALTER TABLE "ScannerAgent" ADD COLUMN     "quotaLimit" INTEGER,
ADD COLUMN     "quotaUsed" INTEGER,
ADD COLUMN     "nextRunAt" TIMESTAMP(3),
ADD COLUMN     "runRequestedAt" TIMESTAMP(3),
ADD COLUMN     "note" TEXT;

-- CreateTable
CREATE TABLE "EtsyKeywordQuery" (
    "keyword" TEXT NOT NULL,
    "category" TEXT,
    "subCategory" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "leasedBy" TEXT,
    "leasedUntil" TIMESTAMP(3),
    "searchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtsyKeywordQuery_pkey" PRIMARY KEY ("keyword")
);

-- CreateTable
CREATE TABLE "EtsyKeyword" (
    "keyword" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "category" TEXT,
    "subCategory" TEXT,
    "avgSearches" INTEGER,
    "avgClicks" INTEGER,
    "ctr" DOUBLE PRECISION,
    "competition" INTEGER,
    "difficulty" INTEGER,
    "good" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsyKeyword_pkey" PRIMARY KEY ("keyword")
);

-- CreateTable
CREATE TABLE "EtsyRankTarget" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "title" TEXT,
    "shopName" TEXT,
    "own" BOOLEAN NOT NULL DEFAULT false,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "nextKeyword" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastCheckedAt" TIMESTAMP(3),
    "leasedBy" TEXT,
    "leasedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtsyRankTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsyRankCheck" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "rank" INTEGER,
    "page" INTEGER,
    "adPosition" INTEGER,
    "scannedItems" INTEGER,
    "saleActive" BOOLEAN,
    "salePercent" INTEGER,
    "saleHoursLeft" DOUBLE PRECISION,
    "cartCount" INTEGER,
    "shopSales" INTEGER,
    "error" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtsyRankCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EtsyKeywordQuery_status_createdAt_idx" ON "EtsyKeywordQuery"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EtsyKeywordQuery_searchedAt_idx" ON "EtsyKeywordQuery"("searchedAt");

-- CreateIndex
CREATE INDEX "EtsyKeyword_category_subCategory_good_avgSearches_idx" ON "EtsyKeyword"("category", "subCategory", "good", "avgSearches");

-- CreateIndex
CREATE INDEX "EtsyKeyword_query_idx" ON "EtsyKeyword"("query");

-- CreateIndex
CREATE UNIQUE INDEX "EtsyRankTarget_listingId_key" ON "EtsyRankTarget"("listingId");

-- CreateIndex
CREATE INDEX "EtsyRankTarget_active_lastCheckedAt_idx" ON "EtsyRankTarget"("active", "lastCheckedAt");

-- CreateIndex
CREATE INDEX "EtsyRankCheck_targetId_checkedAt_idx" ON "EtsyRankCheck"("targetId", "checkedAt");

-- CreateIndex
CREATE INDEX "EtsyRankCheck_checkedAt_idx" ON "EtsyRankCheck"("checkedAt");

-- AddForeignKey
ALTER TABLE "EtsyRankCheck" ADD CONSTRAINT "EtsyRankCheck_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "EtsyRankTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;

