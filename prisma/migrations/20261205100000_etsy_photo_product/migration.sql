-- Etsy: tek fotoğraftan kendi ürünü (AI metin + SharkAPI ortam görselleri)
CREATE TABLE "EtsyPhotoProduct" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "etsyProfileId" TEXT NOT NULL,
    "etsyStoreId" TEXT NOT NULL,
    "note" TEXT,
    "price" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL,
    "originalUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "sceneJobs" JSONB,
    "sceneUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "title" TEXT,
    "description" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "copyAttempts" INTEGER NOT NULL DEFAULT 0,
    "etsyProductId" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EtsyPhotoProduct_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EtsyPhotoProduct_userId_createdAt_idx" ON "EtsyPhotoProduct"("userId", "createdAt");
CREATE INDEX "EtsyPhotoProduct_status_idx" ON "EtsyPhotoProduct"("status");

ALTER TABLE "EtsyPhotoProduct" ADD CONSTRAINT "EtsyPhotoProduct_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
