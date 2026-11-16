-- Mağaza kurulumu: politika/sayfa önizlemesi (taslak) ve son uygulama anı.

ALTER TABLE "ShopifyAccount" ADD COLUMN "storeSetupDraft" JSONB;
ALTER TABLE "ShopifyAccount" ADD COLUMN "storeSetupAppliedAt" TIMESTAMP(3);
