-- Payroll as one syncing subscriber (docs/refactoring-plan.md, D1-D4, M2).

CREATE TYPE "EarningChangeReason" AS ENUM (
  'VISIT_EDITED',
  'VISIT_CANCELLED',
  'VISIT_REOPENED',
  'VISIT_DELETED',
  'PRODUCT_RETURNED',
  'SALE_VOIDED',
  'LOYALTY_REFUNDED',
  'BONUS_PART_CHANGED'
);

ALTER TABLE "StaffEarning"
  ADD COLUMN "lineKey" TEXT,
  ADD COLUMN "correctsEarnedOn" DATE,
  ADD COLUMN "changeReason" "EarningChangeReason",
  ADD COLUMN "sourceEventId" TEXT,
  ADD COLUMN "changeNote" VARCHAR(500);

-- The source line of every commission row.
UPDATE "StaffEarning"
SET "lineKey" = 'booking-item:' || "bookingItemId"
WHERE "source" = 'BOOKING' AND "bookingItemId" IS NOT NULL;

UPDATE "StaffEarning"
SET "lineKey" = 'order-item:' || "orderItemId"
WHERE "source" IN ('PRODUCT_SALE', 'LOYALTY_SALE') AND "orderItemId" IS NOT NULL;

-- Why each old correction exists, by the kind of its key and the state of its source.
UPDATE "StaffEarning" e
SET "changeReason" = CASE
    WHEN b."deletedAt" IS NOT NULL THEN 'VISIT_DELETED'::"EarningChangeReason"
    WHEN b."status" = 'CANCELLED' THEN 'VISIT_CANCELLED'::"EarningChangeReason"
    ELSE 'VISIT_REOPENED'::"EarningChangeReason"
  END
FROM "Booking" b
WHERE e."source" = 'BOOKING'
  AND e."type" = 'CORRECTION'
  AND e."idempotencyKey" LIKE '%:reversal'
  AND b."id" = e."bookingId";

UPDATE "StaffEarning"
SET "changeReason" = 'VISIT_EDITED'
WHERE "source" = 'BOOKING' AND "type" = 'CORRECTION' AND "changeReason" IS NULL;

UPDATE "StaffEarning"
SET "changeReason" = CASE
    WHEN "orderReturnItemId" IS NOT NULL THEN 'PRODUCT_RETURNED'::"EarningChangeReason"
    ELSE 'SALE_VOIDED'::"EarningChangeReason"
  END
WHERE "source" = 'PRODUCT_SALE' AND "type" = 'CORRECTION';

UPDATE "StaffEarning"
SET "changeReason" = CASE
    WHEN "idempotencyKey" LIKE '%:refund' THEN 'LOYALTY_REFUNDED'::"EarningChangeReason"
    ELSE 'SALE_VOIDED'::"EarningChangeReason"
  END
WHERE "source" = 'LOYALTY_SALE' AND "type" = 'CORRECTION';

-- A correction keeps the commission type of its line; CORRECTION is left for manual period corrections.
UPDATE "StaffEarning" SET "type" = 'SERVICE_COMMISSION'
WHERE "source" = 'BOOKING' AND "type" = 'CORRECTION';
UPDATE "StaffEarning" SET "type" = 'PRODUCT_COMMISSION'
WHERE "source" = 'PRODUCT_SALE' AND "type" = 'CORRECTION';
UPDATE "StaffEarning" SET "type" = 'LOYALTY_SALE_COMMISSION'
WHERE "source" = 'LOYALTY_SALE' AND "type" = 'CORRECTION';

-- Negative rows are plain corrections now: no link to the row they reverse, no link to the return line.
ALTER TABLE "StaffEarning" DROP CONSTRAINT "StaffEarning_reversesEarningId_fkey";
DROP INDEX "StaffEarning_reversesEarningId_key";
ALTER TABLE "StaffEarning" DROP COLUMN "reversesEarningId";

ALTER TABLE "StaffEarning" DROP CONSTRAINT "StaffEarning_orderReturnItemId_fkey";
DROP INDEX "StaffEarning_orderReturnItemId_idx";
ALTER TABLE "StaffEarning" DROP COLUMN "orderReturnItemId";

CREATE INDEX "StaffEarning_locationId_lineKey_staffId_idx" ON "StaffEarning"("locationId", "lineKey", "staffId");

-- Raw SQL, so not in schema.prisma: every commission row names its source line.
ALTER TABLE "StaffEarning" ADD CONSTRAINT "StaffEarning_lineKey_check"
  CHECK ("source" NOT IN ('BOOKING', 'PRODUCT_SALE', 'LOYALTY_SALE') OR "lineKey" IS NOT NULL);
