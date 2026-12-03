-- Çok sahneli reklam videosu + rakip reklam analizi (tamamen additive)

CREATE TABLE "AdVideoJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "step" TEXT,
    "scenes" JSONB NOT NULL DEFAULT '[]',
    "voiceText" TEXT,
    "audioUrl" TEXT,
    "composeRequestId" TEXT,
    "videoUrl" TEXT,
    "error" TEXT,
    "priceUsd" DOUBLE PRECISION NOT NULL,
    "refunded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AdVideoJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdVideoJob_userId_createdAt_idx" ON "AdVideoJob"("userId", "createdAt");

ALTER TABLE "AdVideoJob" ADD CONSTRAINT "AdVideoJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AdVideoJob" ADD CONSTRAINT "AdVideoJob_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "ShopifyListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CompetitorAdScan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scanning',
    "apifyRunId" TEXT,
    "ads" JSONB,
    "analysis" JSONB,
    "error" TEXT,
    "priceUsd" DOUBLE PRECISION NOT NULL,
    "refunded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "CompetitorAdScan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CompetitorAdScan_userId_createdAt_idx" ON "CompetitorAdScan"("userId", "createdAt");
CREATE INDEX "CompetitorAdScan_keyword_status_completedAt_idx" ON "CompetitorAdScan"("keyword", "status", "completedAt");

ALTER TABLE "CompetitorAdScan" ADD CONSTRAINT "CompetitorAdScan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompetitorAdScan" ADD CONSTRAINT "CompetitorAdScan_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "ShopifyListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
