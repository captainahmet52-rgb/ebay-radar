-- Kullanıcının kendi yasaklı markaları + ilan son dokunuşu ayarları (yalnız ekleme)
ALTER TABLE "User" ADD COLUMN "ebayStripBrand" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "ebayPhotosInDescription" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "UserBlockedBrand" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserBlockedBrand_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserBlockedBrand_userId_normalized_key" ON "UserBlockedBrand"("userId", "normalized");

ALTER TABLE "UserBlockedBrand" ADD CONSTRAINT "UserBlockedBrand_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
