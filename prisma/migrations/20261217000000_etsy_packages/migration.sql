ALTER TABLE "EtsyStore" ADD COLUMN "extraImages" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EtsyStore" ADD COLUMN "planPeriodStart" TIMESTAMP(3);
ALTER TABLE "EtsyStore" ALTER COLUMN "plan" SET DEFAULT 'atolye';
UPDATE "EtsyStore" SET "plan" = 'atolye' WHERE "plan" = 'starter';
UPDATE "EtsyStore" SET "plan" = 'zirve' WHERE "plan" = 'turbo';
UPDATE "EtsyStore" SET "intervalHours" = 12 WHERE "plan" = 'atolye';
UPDATE "EtsyStore" SET "intervalHours" = 4 WHERE "plan" = 'zirve';
