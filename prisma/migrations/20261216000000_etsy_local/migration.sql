-- AlterTable
ALTER TABLE "User" ADD COLUMN     "etsyProfileId" TEXT;

-- CreateTable
CREATE TABLE "EtsyStore" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subCategory" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'TRY',
    "status" TEXT NOT NULL DEFAULT 'active',
    "clientId" TEXT NOT NULL,
    "paymentStatus" TEXT NOT NULL DEFAULT 'pending',
    "plan" TEXT NOT NULL DEFAULT 'starter',
    "planExpiresAt" TIMESTAMP(3),
    "referenceImage" TEXT,
    "automationActive" BOOLEAN NOT NULL DEFAULT false,
    "intervalHours" INTEGER NOT NULL DEFAULT 8,
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsyStore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsyProduct" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "storeId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "price" DOUBLE PRECISION,
    "currency" TEXT NOT NULL DEFAULT 'TRY',
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'pending',
    "uploadStatus" TEXT NOT NULL DEFAULT 'waiting',
    "etsyListingId" TEXT,
    "category" TEXT,
    "subCategory" TEXT,
    "sourceUrl" TEXT,
    "digitalFileUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsyProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EtsyCatalogPrice" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subCategory" TEXT NOT NULL,
    "priceTry" DOUBLE PRECISION,
    "priceUsd" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "EtsyCatalogPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EtsyStore_clientId_key" ON "EtsyStore"("clientId");

-- CreateIndex
CREATE INDEX "EtsyStore_automationActive_nextRunAt_idx" ON "EtsyStore"("automationActive", "nextRunAt");

-- CreateIndex
CREATE INDEX "EtsyStore_userId_createdAt_idx" ON "EtsyStore"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "EtsyProduct_userId_createdAt_idx" ON "EtsyProduct"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "EtsyProduct_storeId_uploadStatus_idx" ON "EtsyProduct"("storeId", "uploadStatus");

-- CreateIndex
CREATE UNIQUE INDEX "EtsyCatalogPrice_category_subCategory_key" ON "EtsyCatalogPrice"("category", "subCategory");

-- CreateIndex
CREATE UNIQUE INDEX "User_etsyProfileId_key" ON "User"("etsyProfileId");

-- AddForeignKey
ALTER TABLE "EtsyStore" ADD CONSTRAINT "EtsyStore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EtsyProduct" ADD CONSTRAINT "EtsyProduct_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EtsyProduct" ADD CONSTRAINT "EtsyProduct_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "EtsyStore"("id") ON DELETE CASCADE ON UPDATE CASCADE;
