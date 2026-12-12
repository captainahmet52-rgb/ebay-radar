-- AlterTable
ALTER TABLE "ScannerAgent" ADD COLUMN     "serverId" TEXT;

-- CreateTable
CREATE TABLE "KaptanServer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ip" TEXT,
    "provider" TEXT,
    "monthlyUsd" INTEGER,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KaptanServer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KaptanExpense" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountUsd" DECIMAL(10,2) NOT NULL,
    "description" TEXT NOT NULL,
    "paidBy" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "spentOn" TIMESTAMP(3) NOT NULL,
    "serverId" TEXT,
    "status" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KaptanExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KaptanTask" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "howTo" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "status" TEXT NOT NULL DEFAULT 'open',
    "note" TEXT,
    "lastCheck" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,

    CONSTRAINT "KaptanTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KaptanDailyReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "callsTalked" INTEGER NOT NULL DEFAULT 0,
    "salesCount" INTEGER NOT NULL DEFAULT 0,
    "callNotes" TEXT,
    "whatsappMinutes" INTEGER NOT NULL DEFAULT 0,
    "whatsappReplied" INTEGER NOT NULL DEFAULT 0,
    "opsNote" TEXT,
    "percentDone" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KaptanDailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesLead" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "source" TEXT NOT NULL,
    "market" TEXT NOT NULL DEFAULT 'general',
    "customerNote" TEXT,
    "sourceUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pool',
    "claimedById" TEXT,
    "claimedAt" TIMESTAMP(3),
    "appointmentAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "round" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesCallLog" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesCallLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KaptanChatMessage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KaptanChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KaptanServer_status_idx" ON "KaptanServer"("status");

-- CreateIndex
CREATE INDEX "KaptanExpense_status_spentOn_idx" ON "KaptanExpense"("status", "spentOn");

-- CreateIndex
CREATE INDEX "KaptanExpense_userId_spentOn_idx" ON "KaptanExpense"("userId", "spentOn");

-- CreateIndex
CREATE INDEX "KaptanTask_status_openedAt_idx" ON "KaptanTask"("status", "openedAt");

-- CreateIndex
CREATE INDEX "KaptanTask_dedupeKey_status_idx" ON "KaptanTask"("dedupeKey", "status");

-- CreateIndex
CREATE UNIQUE INDEX "KaptanDailyReport_userId_day_key" ON "KaptanDailyReport"("userId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "SalesLead_sourceUserId_key" ON "SalesLead"("sourceUserId");

-- CreateIndex
CREATE INDEX "SalesLead_status_createdAt_idx" ON "SalesLead"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SalesLead_claimedById_status_idx" ON "SalesLead"("claimedById", "status");

-- CreateIndex
CREATE INDEX "SalesLead_appointmentAt_idx" ON "SalesLead"("appointmentAt");

-- CreateIndex
CREATE INDEX "SalesCallLog_leadId_createdAt_idx" ON "SalesCallLog"("leadId", "createdAt");

-- CreateIndex
CREATE INDEX "SalesCallLog_userId_createdAt_idx" ON "SalesCallLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "KaptanChatMessage_userId_createdAt_idx" ON "KaptanChatMessage"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "SalesCallLog" ADD CONSTRAINT "SalesCallLog_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "SalesLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

