-- Which reminder the row waits for: a moment that passed before it was planned is never sent.
ALTER TABLE "BookingReminder" ADD COLUMN "reminderKey" TEXT;

-- As `reminderKey()` in sms-reminder.rules.ts: the start of the visit and the moment, both ISO in UTC.
UPDATE "BookingReminder" r
SET "reminderKey" = to_char(b."startAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || '|' || to_char(r."sendAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "Booking" b
WHERE b."id" = r."bookingId";

ALTER TABLE "BookingReminder" ALTER COLUMN "reminderKey" SET NOT NULL;
