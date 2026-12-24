ALTER TABLE "EtsyRadarMatch" ADD COLUMN "apifyRunId" TEXT;
CREATE INDEX "EtsyRadarMatch_apifyRunId_idx" ON "EtsyRadarMatch"("apifyRunId");
