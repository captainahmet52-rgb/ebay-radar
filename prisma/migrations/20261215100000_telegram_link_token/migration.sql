-- Tek tıkla Telegram bağlama jetonu (yalnız sha256 hash + son kullanma + hangi bot) ve
-- bakiye-yetersiz uyarısı susturma zamanı — YALNIZ yeni sütunlar (additive).
ALTER TABLE "User" ADD COLUMN     "telegramLinkTokenHash" TEXT,
ADD COLUMN     "telegramLinkExpiresAt" TIMESTAMP(3),
ADD COLUMN     "telegramLinkBot" TEXT,
ADD COLUMN     "lowBalanceNotifiedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_telegramLinkTokenHash_key" ON "User"("telegramLinkTokenHash");
