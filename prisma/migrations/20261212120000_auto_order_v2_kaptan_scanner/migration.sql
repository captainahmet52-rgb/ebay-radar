-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "lastScrapeSource" TEXT,
ADD COLUMN     "scanLeaseUntil" TIMESTAMP(3),
ADD COLUMN     "scanLeasedBy" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "botAbsorbedUsd" DOUBLE PRECISION,
ADD COLUMN     "botCurrency" TEXT,
ADD COLUMN     "botMarket" TEXT,
ADD COLUMN     "botTotalLocal" DOUBLE PRECISION,
ADD COLUMN     "botZipUsed" TEXT,
ADD COLUMN     "lostHuntAt" TIMESTAMP(3),
ADD COLUMN     "lostHuntResult" TEXT,
ADD COLUMN     "lostHuntTries" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "placedBy" TEXT,
ADD COLUMN     "placedByUserId" TEXT;

-- CreateTable
CREATE TABLE "OpsSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpsSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ScannerAgent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "market" TEXT NOT NULL DEFAULT 'US',
    "vds" TEXT,
    "keyHash" TEXT NOT NULL,
    "keyHint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "lastError" TEXT,
    "captchaAt" TIMESTAMP(3),
    "restUntil" TIMESTAMP(3),
    "todayCount" INTEGER NOT NULL DEFAULT 0,
    "countDay" TEXT,
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScannerAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScanRequest" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "market" TEXT NOT NULL DEFAULT 'US',
    "value" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'radar',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "leasedBy" TEXT,
    "leasedUntil" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "ScanRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScannerAgent_keyHash_key" ON "ScannerAgent"("keyHash");

-- CreateIndex
CREATE INDEX "ScannerAgent_role_market_idx" ON "ScannerAgent"("role", "market");

-- CreateIndex
CREATE INDEX "ScanRequest_kind_market_status_createdAt_idx" ON "ScanRequest"("kind", "market", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScanRequest_kind_market_value_key" ON "ScanRequest"("kind", "market", "value");

-- CreateIndex
CREATE INDEX "Order_botClaimedAt_idx" ON "Order"("botClaimedAt");

-- AlterTable: sipariş verildi ama ücret çekilemedi (bakiye yetersiz) → tahsil edilecek tutar
ALTER TABLE "Order" ADD COLUMN     "botChargeDueUsd" DOUBLE PRECISION;

-- CreateIndex
CREATE INDEX "Order_botChargeDueUsd_idx" ON "Order"("botChargeDueUsd");

-- Backfill: kayıp sipariş avı kapsamı (placedBy sütunu bu migration'da eklendi).
-- Botun verdiği (şirket hesabı) siparişler satıcı eklentisi avına karışmasın.
UPDATE "Order" SET "placedBy" = 'bot' WHERE "placedBy" IS NULL AND "botClaimedAt" IS NOT NULL AND "amazonOrderId" IS NOT NULL;
-- Satıcının kendi eklentisiyle verdiği siparişler
UPDATE "Order" SET "placedBy" = 'seller' WHERE "placedBy" IS NULL AND "managedStatus" = 'self_order' AND "amazonOrderId" IS NOT NULL;
