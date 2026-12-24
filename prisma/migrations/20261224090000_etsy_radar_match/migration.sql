CREATE TABLE "EtsyRadarMatch" (
  "id" TEXT NOT NULL, "listingId" TEXT NOT NULL, "source" TEXT NOT NULL, "query" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3), CONSTRAINT "EtsyRadarMatch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EtsyRadarMatch_listingId_source_key" ON "EtsyRadarMatch"("listingId", "source");
CREATE INDEX "EtsyRadarMatch_status_requestedAt_idx" ON "EtsyRadarMatch"("status", "requestedAt");
CREATE TABLE "EtsyRadarMatchItem" (
  "id" TEXT NOT NULL, "matchId" TEXT NOT NULL, "productId" TEXT NOT NULL, "title" TEXT NOT NULL,
  "imageUrl" TEXT, "price" DOUBLE PRECISION, "currency" TEXT, "soldCount" INTEGER,
  "position" INTEGER NOT NULL, CONSTRAINT "EtsyRadarMatchItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EtsyRadarMatchItem_matchId_fkey" FOREIGN KEY ("matchId")
    REFERENCES "EtsyRadarMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EtsyRadarMatchItem_matchId_productId_key" ON "EtsyRadarMatchItem"("matchId", "productId");
