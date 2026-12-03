-- Teslim fotoğrafı ("paket gelmedi" diyen alıcıya kanıt). Tamamen additive.
ALTER TABLE "Order" ADD COLUMN "buyerUsername" TEXT;
ALTER TABLE "Order" ADD COLUMN "deliveryPhotoTries" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "DeliveryPhoto" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "image" BYTEA NOT NULL,
    "deliveredLine" TEXT,
    "location" TEXT,
    "epsUrl" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeliveryPhoto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeliveryPhoto_orderId_key" ON "DeliveryPhoto"("orderId");
CREATE UNIQUE INDEX "DeliveryPhoto_token_key" ON "DeliveryPhoto"("token");

ALTER TABLE "DeliveryPhoto" ADD CONSTRAINT "DeliveryPhoto_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
