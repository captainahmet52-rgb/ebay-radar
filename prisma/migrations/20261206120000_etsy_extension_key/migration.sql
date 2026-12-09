-- CreateTable
CREATE TABLE "EtsyExtensionKey" (
    "etsyProfileId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "keyHint" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "EtsyExtensionKey_pkey" PRIMARY KEY ("etsyProfileId")
);

-- CreateIndex
CREATE UNIQUE INDEX "EtsyExtensionKey_keyHash_key" ON "EtsyExtensionKey"("keyHash");

