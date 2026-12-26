-- Müşterinin kendi adresi, kademeli marj, en az net kâr, teslim süresi sınırı. Hepsi kapalı/boş başlar.
ALTER TABLE "User" ADD COLUMN "uploadMarginTiers" JSONB,
ADD COLUMN "uploadMinProfitAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "uploadMaxDeliveryDays" INTEGER;

ALTER TABLE "EbayAccount" ADD COLUMN "ownAddress" JSONB,
ADD COLUMN "merchantLocationKeyOwn" TEXT;

ALTER TABLE "DepotProduct" ADD COLUMN "deliveryDays" INTEGER;
