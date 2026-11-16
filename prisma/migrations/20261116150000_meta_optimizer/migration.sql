-- Meta kampanya optimizasyonu: karar/not, ürün sipariş sayısı, zarar koruması.

ALTER TABLE "MetaCampaign" ADD COLUMN "optVerdict" TEXT;
ALTER TABLE "MetaCampaign" ADD COLUMN "optNote" TEXT;
ALTER TABLE "MetaCampaign" ADD COLUMN "ordersAttributed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MetaCampaign" ADD COLUMN "lossGuardPausedAt" TIMESTAMP(3);
ALTER TABLE "MetaCampaign" ADD COLUMN "lossGuardSpendUsd" DOUBLE PRECISION;

ALTER TABLE "MetaAccount" ADD COLUMN "autoStopLosers" BOOLEAN NOT NULL DEFAULT true;
