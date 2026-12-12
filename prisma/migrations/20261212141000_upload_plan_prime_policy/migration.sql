-- AlterTable
ALTER TABLE "EbayAccount" ADD COLUMN     "dailyUploadLimit" INTEGER,
ADD COLUMN     "ebayRegisteredAt" TIMESTAMP(3),
ADD COLUMN     "feedbackScore" INTEGER,
ADD COLUMN     "fulfillmentPolicyIdFast" TEXT,
ADD COLUMN     "limitNoticeAt" TIMESTAMP(3),
ADD COLUMN     "limitsCheckedAt" TIMESTAMP(3),
ADD COLUMN     "recommendedDailyUpload" INTEGER,
ADD COLUMN     "sellingLimitAmount" DOUBLE PRECISION,
ADD COLUMN     "sellingLimitCurrency" TEXT,
ADD COLUMN     "sellingLimitQty" INTEGER;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "isPrime" BOOLEAN;
