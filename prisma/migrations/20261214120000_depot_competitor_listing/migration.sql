-- AlterTable
ALTER TABLE "DepotProduct" ADD COLUMN     "competitorAspects" JSONB,
ADD COLUMN     "competitorCategoryPath" TEXT,
ADD COLUMN     "competitorItemId" TEXT,
ADD COLUMN     "competitorTitle" TEXT;
