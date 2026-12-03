-- eBay ilan içeriği (AI metin + SharkAPI görselleri), VeRO marka listesi,
-- varyasyonlu ilan, eklenti anahtarı, otomatik sipariş ve alıcı mesajları.
-- Tamamen additive (mevcut veriye dokunmaz).

ALTER TABLE "User" ADD COLUMN "telegramChatId" TEXT;
ALTER TABLE "User" ADD COLUMN "ebayAutoReplyEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "EbayAccount" ADD COLUMN "messagesSyncedAt" TIMESTAMP(3);

ALTER TABLE "Product" ADD COLUMN "amazonDetails" JSONB;
ALTER TABLE "Product" ADD COLUMN "amazonDetailsAt" TIMESTAMP(3);
ALTER TABLE "Product" ADD COLUMN "ebayImageUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Product" ADD COLUMN "ebayImageStatus" TEXT;
ALTER TABLE "Product" ADD COLUMN "ebayImageJobs" JSONB;
ALTER TABLE "Product" ADD COLUMN "ebayImageError" TEXT;
ALTER TABLE "Product" ADD COLUMN "ebayImageStartedAt" TIMESTAMP(3);

ALTER TABLE "Listing" ADD COLUMN "variationGroupId" TEXT;
ALTER TABLE "Listing" ADD COLUMN "variantAspects" JSONB;

ALTER TABLE "Order" ADD COLUMN "autoOrderStatus" TEXT;
ALTER TABLE "Order" ADD COLUMN "autoOrderError" TEXT;
ALTER TABLE "Order" ADD COLUMN "amazonOrderId" TEXT;
ALTER TABLE "Order" ADD COLUMN "autoOrderedAt" TIMESTAMP(3);

CREATE TABLE "EbayListingContent" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "marketplace" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "aspects" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EbayListingContent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EbayListingContent_productId_marketplace_categoryId_key" ON "EbayListingContent"("productId", "marketplace", "categoryId");
ALTER TABLE "EbayListingContent" ADD CONSTRAINT "EbayListingContent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BlockedBrand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BlockedBrand_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BlockedBrand_name_key" ON "BlockedBrand"("name");

CREATE TABLE "EbayVariationGroup" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ebayAccountId" TEXT NOT NULL,
    "groupKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "variesBy" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "ebayListingId" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EbayVariationGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EbayVariationGroup_groupKey_key" ON "EbayVariationGroup"("groupKey");
CREATE INDEX "EbayVariationGroup_ebayAccountId_idx" ON "EbayVariationGroup"("ebayAccountId");
ALTER TABLE "EbayVariationGroup" ADD CONSTRAINT "EbayVariationGroup_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EbayVariationGroup" ADD CONSTRAINT "EbayVariationGroup_ebayAccountId_fkey" FOREIGN KEY ("ebayAccountId") REFERENCES "EbayAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_variationGroupId_fkey" FOREIGN KEY ("variationGroupId") REFERENCES "EbayVariationGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ExtensionToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "name" TEXT,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExtensionToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExtensionToken_tokenHash_key" ON "ExtensionToken"("tokenHash");
CREATE INDEX "ExtensionToken_userId_idx" ON "ExtensionToken"("userId");
ALTER TABLE "ExtensionToken" ADD CONSTRAINT "ExtensionToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "EbayBuyerMessage" (
    "id" TEXT NOT NULL,
    "ebayAccountId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "itemId" TEXT,
    "sender" TEXT,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "category" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "reply" TEXT,
    "error" TEXT,
    "receivedAt" TIMESTAMP(3),
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EbayBuyerMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EbayBuyerMessage_ebayAccountId_messageId_key" ON "EbayBuyerMessage"("ebayAccountId", "messageId");
CREATE INDEX "EbayBuyerMessage_ebayAccountId_status_idx" ON "EbayBuyerMessage"("ebayAccountId", "status");
ALTER TABLE "EbayBuyerMessage" ADD CONSTRAINT "EbayBuyerMessage_ebayAccountId_fkey" FOREIGN KEY ("ebayAccountId") REFERENCES "EbayAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
