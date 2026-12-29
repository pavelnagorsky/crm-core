-- Who closed the time: a master with calendar.blocks.own opens only their own. No backfill, no foreign key, as the other
-- createdByUserId columns.
ALTER TABLE "CalendarEvent" ADD COLUMN "createdByUserId" TEXT;
