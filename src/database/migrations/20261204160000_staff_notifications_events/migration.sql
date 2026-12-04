-- Staff notifications on domain events (docs/staff-notifications-events-plan.md, docs/staff-notifications-api.md):
-- kind instead of event, brand rows, idempotency by the source event, link and data by kind.

-- Kind instead of event: the same values.
ALTER TYPE "StaffNotificationEvent" RENAME TO "StaffNotificationKind";
ALTER TABLE "StaffNotification" RENAME COLUMN "event" TO "kind";

-- Every row belongs to a brand; a row without a location belongs to the whole brand.
ALTER TABLE "StaffNotification" ADD COLUMN "brandId" TEXT;
UPDATE "StaffNotification" AS n
SET "brandId" = l."brandId"
FROM "Location" AS l
WHERE l."id" = n."locationId";
ALTER TABLE "StaffNotification" ALTER COLUMN "brandId" SET NOT NULL;
ALTER TABLE "StaffNotification" ALTER COLUMN "locationId" DROP NOT NULL;
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "StaffNotification_userId_brandId_deliveredAt_idx" ON "StaffNotification"("userId", "brandId", "deliveredAt");

-- A redelivered domain event creates nothing new. Old rows have no source event.
ALTER TABLE "StaffNotification" ADD COLUMN "sourceEventId" TEXT;
CREATE UNIQUE INDEX "StaffNotification_sourceEventId_userId_kind_key" ON "StaffNotification"("sourceEventId", "userId", "kind");

-- Where a click leads, stored with the row.
ALTER TABLE "StaffNotification" ADD COLUMN "link" JSONB;
UPDATE "StaffNotification"
SET "link" = CASE
  WHEN "kind" = 'LOW_STOCK' THEN jsonb_build_object('type', 'INVENTORY_LOW_STOCK', 'locationId', "locationId")
  WHEN "kind" = 'SMS_SERVICE_FAILED' THEN jsonb_build_object('type', 'SMS_CONNECTION', 'locationId', "locationId")
  WHEN "bookingId" IS NOT NULL THEN jsonb_build_object('type', 'BOOKING', 'locationId', "locationId", 'bookingId', "bookingId")
  ELSE jsonb_build_object('type', 'REVIEWS', 'locationId', "locationId")
END;
ALTER TABLE "StaffNotification" ALTER COLUMN "link" SET NOT NULL;

-- The text data by kind, with `kind` inside. Colleague changes still waiting keep their empty payload.
UPDATE "StaffNotification"
SET "payload" = CASE
  WHEN "kind" = 'REVIEW_CREATED' THEN jsonb_build_object(
    'kind', "kind", 'rating', "payload"->'rating', 'clientName', "payload"->'clientName',
    'serviceTitle', "payload"->'serviceTitle', 'staffName', "payload"->'staffName',
    'startAt', "payload"->'startAt', 'endAt', "payload"->'endAt')
  WHEN "kind" = 'SMS_FAILED' THEN jsonb_build_object(
    'kind', "kind", 'smsKind', "payload"->'smsKind', 'clientName', "payload"->'clientName',
    'serviceTitle', "payload"->'serviceTitle', 'staffName', "payload"->'staffName',
    'startAt', "payload"->'startAt', 'endAt', "payload"->'endAt')
  WHEN "kind" = 'SMS_SERVICE_FAILED' THEN jsonb_build_object(
    'kind', "kind", 'smsProvider', "payload"->'smsProvider', 'smsError', "payload"->'smsError')
  WHEN "kind" = 'LOW_STOCK' THEN jsonb_build_object(
    'kind', "kind", 'products', COALESCE("payload"->'products', '[]'::jsonb))
  ELSE jsonb_build_object(
    'kind', "kind", 'clientName', "payload"->'clientName', 'serviceTitle', "payload"->'serviceTitle',
    'staffName', "payload"->'staffName', 'startAt', "payload"->'startAt', 'endAt', "payload"->'endAt',
    'previousStartAt', "payload"->'previousStartAt')
END
WHERE "kind" IS NOT NULL;
