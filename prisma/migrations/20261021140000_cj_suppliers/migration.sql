-- CJ Dropshipping tedarikçi katmanı (tamamen additive)

ALTER TABLE "AmazonDepotProduct" ADD COLUMN "shopifySupplierId" TEXT;

CREATE TABLE "ProductSupplier" (
    "id" TEXT NOT NULL,
    "depotProductId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'cj',
    "externalProductId" TEXT NOT NULL,
    "externalVariantId" TEXT NOT NULL,
    "variantSku" TEXT,
    "costUsd" DOUBLE PRECISION NOT NULL,
    "shippingUsd" DOUBLE PRECISION,
    "logisticName" TEXT,
    "shippingDays" TEXT,
    "fromCountryCode" TEXT,
    "stockQty" INTEGER NOT NULL DEFAULT 0,
    "stockStatus" TEXT NOT NULL DEFAULT 'out',
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductSupplier_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductSupplier_depotProductId_provider_externalVariantId_key" ON "ProductSupplier"("depotProductId", "provider", "externalVariantId");
CREATE INDEX "ProductSupplier_depotProductId_idx" ON "ProductSupplier"("depotProductId");
CREATE INDEX "ProductSupplier_lastCheckedAt_idx" ON "ProductSupplier"("lastCheckedAt");

ALTER TABLE "ProductSupplier" ADD CONSTRAINT "ProductSupplier_depotProductId_fkey" FOREIGN KEY ("depotProductId") REFERENCES "AmazonDepotProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SupplierSourcingRequest" (
    "id" TEXT NOT NULL,
    "depotProductId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'cj',
    "externalRequestId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "failReason" TEXT,
    "requestedByUserId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierSourcingRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupplierSourcingRequest_depotProductId_provider_key" ON "SupplierSourcingRequest"("depotProductId", "provider");
CREATE INDEX "SupplierSourcingRequest_status_idx" ON "SupplierSourcingRequest"("status");
CREATE INDEX "SupplierSourcingRequest_submittedAt_idx" ON "SupplierSourcingRequest"("submittedAt");

ALTER TABLE "SupplierSourcingRequest" ADD CONSTRAINT "SupplierSourcingRequest_depotProductId_fkey" FOREIGN KEY ("depotProductId") REFERENCES "AmazonDepotProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
