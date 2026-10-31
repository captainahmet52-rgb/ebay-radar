-- AI ürün metni (Shopify başlık/açıklama/SEO/etiket) ortak depoda ürün başına bir kez saklanır.

ALTER TABLE "AmazonDepotProduct" ADD COLUMN "aiCopy" JSONB;
