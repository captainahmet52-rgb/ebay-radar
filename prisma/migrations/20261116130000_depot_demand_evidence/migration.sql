-- "Neden bu ürün?" kartı: Radar'ın ürünü bulduğu talep sinyalleri + arama terimi.

ALTER TABLE "AmazonDepotProduct" ADD COLUMN "demandEvidence" JSONB;
ALTER TABLE "AmazonDepotProduct" ADD COLUMN "searchQuery" TEXT;
