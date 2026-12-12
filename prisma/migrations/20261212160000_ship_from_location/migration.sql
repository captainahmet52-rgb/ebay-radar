-- AlterTable
ALTER TABLE "EbayAccount" ADD COLUMN     "canListFromUs" BOOLEAN,
ADD COLUMN     "merchantLocationKeyTr" TEXT,
ADD COLUMN     "shipFromMode" TEXT NOT NULL DEFAULT 'auto',
ADD COLUMN     "usTestAt" TIMESTAMP(3),
ADD COLUMN     "usTestResult" TEXT;

