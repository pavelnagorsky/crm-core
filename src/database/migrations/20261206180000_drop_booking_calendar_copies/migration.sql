-- Visits no longer have copies in the calendar (docs/refactoring-plan.md, Ф8, В5 = b):
-- availability and conflicts read active booking items, CalendarEvent keeps only blocks and
-- integration events.
DELETE FROM "CalendarEvent" WHERE "type" = 'BOOKING';

ALTER TABLE "BookingItem" DROP CONSTRAINT "BookingItem_calendarEventId_fkey";
DROP INDEX "BookingItem_calendarEventId_key";
ALTER TABLE "BookingItem" DROP COLUMN "calendarEventId";

CREATE TYPE "CalendarEventType_new" AS ENUM ('BLOCK', 'INTEGRATION');
ALTER TABLE "CalendarEvent" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "CalendarEvent" ALTER COLUMN "type" TYPE "CalendarEventType_new" USING ("type"::text::"CalendarEventType_new");
ALTER TYPE "CalendarEventType" RENAME TO "CalendarEventType_old";
ALTER TYPE "CalendarEventType_new" RENAME TO "CalendarEventType";
DROP TYPE "CalendarEventType_old";
ALTER TABLE "CalendarEvent" ALTER COLUMN "type" SET DEFAULT 'BLOCK';

-- Availability reads the items of the staff that end after a range starts.
CREATE INDEX "BookingItem_staffId_endAt_idx" ON "BookingItem"("staffId", "endAt");

-- New locations open 90 days ahead; existing locations keep their window.
ALTER TABLE "Location" ALTER COLUMN "advanceBookingWindowDays" SET DEFAULT 90;
