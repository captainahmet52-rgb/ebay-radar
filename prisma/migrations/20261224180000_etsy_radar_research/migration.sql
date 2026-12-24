-- AlterTable
ALTER TABLE "EtsyRadarMatch" ADD COLUMN     "label" TEXT,
ADD COLUMN     "researchId" TEXT;

-- CreateTable
CREATE TABLE "EtsyRadarResearch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtsyRadarResearch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsyRadarReview" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "rating" DOUBLE PRECISION,
    "reviewCount" INTEGER,
    "photoReviewCount" INTEGER,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "EtsyRadarReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EtsyRadarResearch_userId_source_createdAt_idx" ON "EtsyRadarResearch"("userId", "source", "createdAt");

-- CreateIndex
CREATE INDEX "EtsyRadarReview_status_requestedAt_idx" ON "EtsyRadarReview"("status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "EtsyRadarReview_source_productId_key" ON "EtsyRadarReview"("source", "productId");

-- CreateIndex
CREATE INDEX "EtsyRadarMatch_researchId_idx" ON "EtsyRadarMatch"("researchId");

-- AddForeignKey
ALTER TABLE "EtsyRadarMatch" ADD CONSTRAINT "EtsyRadarMatch_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "EtsyRadarResearch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

