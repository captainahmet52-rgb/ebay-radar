-- AlterTable
ALTER TABLE "User" ADD COLUMN     "orderMessages" JSONB;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "adRatePct" DOUBLE PRECISION,
ADD COLUMN     "amazonBuyerId" TEXT,
ADD COLUMN     "amazonPaidSource" TEXT,
ADD COLUMN     "amazonPaidTotal" DOUBLE PRECISION,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "ebayFeeActual" DOUBLE PRECISION,
ADD COLUMN     "sellerNote" TEXT,
ADD COLUMN     "soldViaAd" BOOLEAN;

-- AlterTable
ALTER TABLE "DepotProduct" ADD COLUMN     "sourceSellers" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "AmazonBuyer" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "deviceKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AmazonBuyer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderBuyerMessage" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sending',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderBuyerMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRivalStore" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "marketplace" TEXT NOT NULL DEFAULT 'EBAY_US',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRivalStore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AmazonBuyer_userId_deviceKey_key" ON "AmazonBuyer"("userId", "deviceKey");

-- CreateIndex
CREATE INDEX "OrderBuyerMessage_status_idx" ON "OrderBuyerMessage"("status");

-- CreateIndex
CREATE UNIQUE INDEX "OrderBuyerMessage_orderId_kind_key" ON "OrderBuyerMessage"("orderId", "kind");

-- CreateIndex
CREATE INDEX "UserRivalStore_sellerId_idx" ON "UserRivalStore"("sellerId");

-- CreateIndex
CREATE UNIQUE INDEX "UserRivalStore_userId_sellerId_key" ON "UserRivalStore"("userId", "sellerId");

-- CreateIndex
CREATE INDEX "DepotProduct_sourceSellers_idx" ON "DepotProduct" USING GIN ("sourceSellers");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_amazonBuyerId_fkey" FOREIGN KEY ("amazonBuyerId") REFERENCES "AmazonBuyer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AmazonBuyer" ADD CONSTRAINT "AmazonBuyer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderBuyerMessage" ADD CONSTRAINT "OrderBuyerMessage_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRivalStore" ADD CONSTRAINT "UserRivalStore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

