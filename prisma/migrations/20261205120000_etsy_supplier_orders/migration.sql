-- Etsy tedarikçi akışı: eklentiden gelen siparişler, eklenti sinyali, ürün türleri,
-- tedarikçi siparişleri (kargo + ürün ödemesi) ve dosyalar (etiket/görsel)
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "supplierCategory" TEXT;

-- CreateTable
CREATE TABLE "EtsySupplierOrder" (
    "id" TEXT NOT NULL,
    "shopOrderId" TEXT NOT NULL,
    "sellerUserId" TEXT NOT NULL,
    "supplierUserId" TEXT,
    "productTypeId" TEXT,
    "category" TEXT NOT NULL,
    "typeName" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL,
    "productImage" TEXT,
    "note" TEXT,
    "shippingUsd" DOUBLE PRECISION NOT NULL,
    "shippingChargedUsd" DOUBLE PRECISION,
    "shipmentId" TEXT,
    "carrier" TEXT,
    "trackingNumber" TEXT,
    "costUsd" DOUBLE PRECISION,
    "chargedUsd" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'label_pending',
    "error" TEXT,
    "forwardedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsySupplierOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsySupplierFile" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtsySupplierFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsyShopOrder" (
    "id" TEXT NOT NULL,
    "etsyProfileId" TEXT NOT NULL,
    "etsyStoreId" TEXT NOT NULL,
    "storeName" TEXT,
    "receiptId" TEXT NOT NULL,
    "buyerName" TEXT,
    "total" DOUBLE PRECISION,
    "currency" TEXT,
    "productTitle" TEXT NOT NULL,
    "productImage" TEXT,
    "listingId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "address" JSONB,
    "etsyStatus" TEXT,
    "orderedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsyShopOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsyExtensionPing" (
    "clientId" TEXT NOT NULL,
    "etsyStoreId" TEXT NOT NULL,
    "etsyProfileId" TEXT NOT NULL,
    "version" TEXT,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "lastOrdersAt" TIMESTAMP(3),
    "lastOrdersCount" INTEGER,
    "lastError" TEXT,
    "lastShape" JSONB,

    CONSTRAINT "EtsyExtensionPing_pkey" PRIMARY KEY ("clientId")
);

-- CreateTable
CREATE TABLE "EtsyProductType" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "costTry" DOUBLE PRECISION,
    "weightG" INTEGER,
    "lengthCm" DOUBLE PRECISION,
    "widthCm" DOUBLE PRECISION,
    "heightCm" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsyProductType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EtsySupplierOrder_shopOrderId_key" ON "EtsySupplierOrder"("shopOrderId");

-- CreateIndex
CREATE INDEX "EtsySupplierOrder_supplierUserId_status_idx" ON "EtsySupplierOrder"("supplierUserId", "status");

-- CreateIndex
CREATE INDEX "EtsySupplierOrder_sellerUserId_createdAt_idx" ON "EtsySupplierOrder"("sellerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "EtsySupplierFile_orderId_idx" ON "EtsySupplierFile"("orderId");

-- CreateIndex
CREATE INDEX "EtsyShopOrder_etsyProfileId_createdAt_idx" ON "EtsyShopOrder"("etsyProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EtsyShopOrder_etsyStoreId_receiptId_key" ON "EtsyShopOrder"("etsyStoreId", "receiptId");

-- CreateIndex
CREATE INDEX "EtsyExtensionPing_etsyProfileId_idx" ON "EtsyExtensionPing"("etsyProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "EtsyProductType_category_name_key" ON "EtsyProductType"("category", "name");

-- AddForeignKey
ALTER TABLE "EtsySupplierOrder" ADD CONSTRAINT "EtsySupplierOrder_shopOrderId_fkey" FOREIGN KEY ("shopOrderId") REFERENCES "EtsyShopOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EtsySupplierOrder" ADD CONSTRAINT "EtsySupplierOrder_sellerUserId_fkey" FOREIGN KEY ("sellerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EtsySupplierOrder" ADD CONSTRAINT "EtsySupplierOrder_supplierUserId_fkey" FOREIGN KEY ("supplierUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EtsySupplierFile" ADD CONSTRAINT "EtsySupplierFile_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "EtsySupplierOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

