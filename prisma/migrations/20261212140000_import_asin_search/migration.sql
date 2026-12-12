-- İçe aktarılan ilanlar için Amazon başlık araması (SKU'da ASIN olmayanlar).
-- Yalnız ImportedListing'e iki NULL'lanabilir kolon + bir indeks eklenir (mevcut satırlar etkilenmez).

-- AlterTable
ALTER TABLE "ImportedListing" ADD COLUMN     "searchQuery" TEXT,
ADD COLUMN     "searchedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "ImportedListing_matchStatus_searchedAt_idx" ON "ImportedListing"("matchStatus", "searchedAt");
