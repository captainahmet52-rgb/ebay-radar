-- AlterTable
ALTER TABLE "User" ADD COLUMN     "partnerDiscountPct" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "partnerNotes" TEXT,
ADD COLUMN     "partnerNotifyPrefs" JSONB,
ADD COLUMN     "partnerPayoutInfo" TEXT;

-- CreateTable
CREATE TABLE "PartnerCommission" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "storeId" TEXT,
    "storeLabel" TEXT,
    "plan" TEXT,
    "kind" TEXT NOT NULL,
    "paymentUsd" DECIMAL(10,2) NOT NULL,
    "ratePct" DOUBLE PRECISION NOT NULL,
    "commissionUsd" DECIMAL(10,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'earned',
    "payoutId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerCommission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerPayout" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "amountUsd" DECIMAL(10,2) NOT NULL,
    "payoutInfo" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "adminNote" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "PartnerPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT,
    "leadId" TEXT,
    "repeat" TEXT NOT NULL DEFAULT 'once',
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "everyNDays" INTEGER,
    "timeHm" TEXT NOT NULL,
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerCoachReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "stats" JSONB NOT NULL,
    "text" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerCoachReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartnerCommission_partnerId_createdAt_idx" ON "PartnerCommission"("partnerId", "createdAt");

-- CreateIndex
CREATE INDEX "PartnerCommission_partnerId_status_idx" ON "PartnerCommission"("partnerId", "status");

-- CreateIndex
CREATE INDEX "PartnerCommission_customerId_idx" ON "PartnerCommission"("customerId");

-- CreateIndex
CREATE INDEX "PartnerCommission_payoutId_idx" ON "PartnerCommission"("payoutId");

-- CreateIndex
CREATE INDEX "PartnerPayout_partnerId_requestedAt_idx" ON "PartnerPayout"("partnerId", "requestedAt");

-- CreateIndex
CREATE INDEX "PartnerPayout_status_idx" ON "PartnerPayout"("status");

-- CreateIndex
CREATE INDEX "PartnerReminder_active_nextRunAt_idx" ON "PartnerReminder"("active", "nextRunAt");

-- CreateIndex
CREATE INDEX "PartnerReminder_userId_active_idx" ON "PartnerReminder"("userId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCoachReport_userId_day_key" ON "PartnerCoachReport"("userId", "day");

