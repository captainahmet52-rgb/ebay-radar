-- eBay mağaza bağlantısı koptu (refresh token invalid_grant) bayrağı — YALNIZ yeni sütunlar (additive).
-- needsReauth=true iken otomatik yükleme bu mağazayı atlar, panelde kırmızı uyarı çıkar;
-- yeniden bağlanınca callback bayrağı temizler.
ALTER TABLE "EbayAccount" ADD COLUMN     "needsReauth" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reauthReason" TEXT,
ADD COLUMN     "reauthSince" TIMESTAMP(3);
