-- Only staff confirm a booking: the notification «client confirmed by the link» and its settings topic go.
BEGIN;

DELETE FROM "StaffNotification" WHERE "kind" = 'BOOKING_CONFIRMED_BY_CLIENT';

CREATE TYPE "StaffNotificationKind_new" AS ENUM (
  'BOOKING_CREATED',
  'BOOKING_REQUESTED',
  'BOOKING_CHANGED',
  'BOOKING_CANCELLED',
  'BOOKING_UNASSIGNED',
  'REVIEW_CREATED',
  'SMS_FAILED',
  'SMS_SERVICE_FAILED',
  'LOW_STOCK',
  'SUBSCRIPTION_NOTICE',
  'REQUESTS_UNANSWERED',
  'SCHEDULE_ENDING',
  'SMS_BALANCE_LOW',
  'TRANSFER_RECEIVED',
  'TRANSFER_CANCELLED',
  'INVITATION_ACCEPTED',
  'CERTIFICATES_EXPIRING',
  'ABONEMENTS_EXPIRING'
);

ALTER TABLE "StaffNotification"
  ALTER COLUMN "kind" TYPE "StaffNotificationKind_new"
  USING "kind"::text::"StaffNotificationKind_new";

ALTER TYPE "StaffNotificationKind" RENAME TO "StaffNotificationKind_old";
ALTER TYPE "StaffNotificationKind_new" RENAME TO "StaffNotificationKind";
DROP TYPE "StaffNotificationKind_old";

CREATE TYPE "StaffNotificationTopic_new" AS ENUM (
  'NEW',
  'REQUESTED',
  'REQUESTS_UNANSWERED',
  'CHANGED',
  'CANCELLED',
  'REVIEW',
  'SMS_FAILED',
  'SMS_SERVICE',
  'SMS_BALANCE',
  'LOW_STOCK',
  'TRANSFERS',
  'SCHEDULE_ENDING',
  'CERTIFICATES',
  'TEAM',
  'SUBSCRIPTION'
);

ALTER TABLE "StaffNotificationSettings"
  ALTER COLUMN "inApp" TYPE "StaffNotificationTopic_new"[]
  USING array_remove("inApp"::text[], 'CLIENT_CONFIRMED')::"StaffNotificationTopic_new"[],
  ALTER COLUMN "email" TYPE "StaffNotificationTopic_new"[]
  USING array_remove("email"::text[], 'CLIENT_CONFIRMED')::"StaffNotificationTopic_new"[];

ALTER TYPE "StaffNotificationTopic" RENAME TO "StaffNotificationTopic_old";
ALTER TYPE "StaffNotificationTopic_new" RENAME TO "StaffNotificationTopic";
DROP TYPE "StaffNotificationTopic_old";

COMMIT;
