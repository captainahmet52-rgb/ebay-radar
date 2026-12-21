-- eBay'in kendi mesajları (kısıtlama / limit / politika). Additive: yeni tablo.
CREATE TABLE "EbayNotice" (
    "id" TEXT NOT NULL,
    "ebayAccountId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3),
    "kind" TEXT NOT NULL,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EbayNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EbayNotice_ebayAccountId_messageId_key" ON "EbayNotice"("ebayAccountId", "messageId");
CREATE INDEX "EbayNotice_ebayAccountId_createdAt_idx" ON "EbayNotice"("ebayAccountId", "createdAt");
ALTER TABLE "EbayNotice" ADD CONSTRAINT "EbayNotice_ebayAccountId_fkey" FOREIGN KEY ("ebayAccountId") REFERENCES "EbayAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
