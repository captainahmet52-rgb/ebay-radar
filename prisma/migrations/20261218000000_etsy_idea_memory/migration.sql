-- Global Etsy idea memory. An idea can be attached to at most one generated product.
CREATE TABLE "EtsyIdea" (
    "id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "subCategory" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "ideaKey" TEXT NOT NULL,
    "runId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EtsyIdea_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EtsyIdea_ideaKey_key" ON "EtsyIdea"("ideaKey");
CREATE INDEX "EtsyIdea_category_subCategory_createdAt_idx" ON "EtsyIdea"("category", "subCategory", "createdAt");

ALTER TABLE "EtsyProduct" ADD COLUMN "ideaId" UUID;
CREATE UNIQUE INDEX "EtsyProduct_ideaId_key" ON "EtsyProduct"("ideaId");

ALTER TABLE "EtsyProduct" ADD CONSTRAINT "EtsyProduct_ideaId_fkey"
  FOREIGN KEY ("ideaId") REFERENCES "EtsyIdea"("id") ON DELETE SET NULL ON UPDATE CASCADE;
