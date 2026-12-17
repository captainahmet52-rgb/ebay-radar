ALTER TABLE "EtsyCatalogPrice" ADD COLUMN "referenceImage" TEXT;
ALTER TABLE "EtsyStore" ADD COLUMN "imagePrompts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Eski katalogdaki tek canlı 3D/Anahtarlık mağazasını yeni ürün adıyla eşleştir.
UPDATE "EtsyStore"
SET "subCategory" = '3D anahtarlık'
WHERE "category" = '3D' AND "subCategory" = 'Anahtarlık';
