-- Kaptan filo planı: "son 7 günde depoya giren ürün" sayımı createdAt'e göre (DepotProduct büyüdükçe tam tarama olmasın).
CREATE INDEX IF NOT EXISTS "DepotProduct_createdAt_idx" ON "DepotProduct"("createdAt");
