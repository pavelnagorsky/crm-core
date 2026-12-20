-- The staff the client knows of a booking, and the switches and texts of the SMS about group sessions.

-- AlterTable
ALTER TABLE "BookingClientNotice" ADD COLUMN "knownStaffIds" JSONB;

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN "smsSessionStaffChanged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textSessionStaffChanged" VARCHAR(300),
ADD COLUMN "smsSessionCancelled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textSessionCancelled" VARCHAR(300),
ADD COLUMN "smsSeriesEnrolled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textSeriesEnrolled" VARCHAR(300),
ADD COLUMN "smsSeriesChanged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textSeriesChanged" VARCHAR(300),
ADD COLUMN "smsSeriesEnded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textSeriesEnded" VARCHAR(300),
ADD COLUMN "smsSeriesLeft" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textSeriesLeft" VARCHAR(300);
