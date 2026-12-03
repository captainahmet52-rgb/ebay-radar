-- Sipariş botu (VDS'te çalışan ayrı Chrome eklentisi). Tamamen additive.
ALTER TABLE "User" ADD COLUMN "botAutoOrder" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN "botReservedUsd" DOUBLE PRECISION;
ALTER TABLE "Order" ADD COLUMN "botClaimedAt" TIMESTAMP(3);
