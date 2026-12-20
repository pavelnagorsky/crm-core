-- The waitlist of group sessions (docs/companies-groups-tech.md, 6.6).

-- CreateEnum
CREATE TYPE "GroupWaitlistStatus" AS ENUM ('WAITING', 'ENROLLED', 'LEFT', 'REMOVED', 'FAILED');

-- AlterTable
ALTER TABLE "Location" ADD COLUMN "waitlistCutoffMinutes" INTEGER NOT NULL DEFAULT 120;
ALTER TABLE "Location" ADD CONSTRAINT "Location_waitlistCutoffMinutes_check" CHECK ("waitlistCutoffMinutes" BETWEEN 0 AND 1440);

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN "fromWaitlist" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN "smsWaitlistEnrolled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "textWaitlistEnrolled" VARCHAR(300);

-- CreateTable
CREATE TABLE "GroupWaitlistEntry" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "firstName" VARCHAR(100) NOT NULL,
    "lastName" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "email" VARCHAR(254),
    "seats" SMALLINT NOT NULL,
    "status" "GroupWaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "failReason" VARCHAR(64),
    "bookingId" TEXT,
    "phoneUnverified" BOOLEAN NOT NULL DEFAULT false,
    "requestIp" VARCHAR(64),
    "byAbonement" BOOLEAN NOT NULL DEFAULT false,
    "channel" "BookingChannel" NOT NULL,
    "bookingPageId" TEXT,
    "bookingWidgetId" TEXT,
    "trafficSource" "TrafficSource" NOT NULL,
    "trafficSourceDetail" VARCHAR(64),
    "idempotencyKey" VARCHAR(36) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupWaitlistEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "GroupWaitlistEntry_seats_check" CHECK ("seats" BETWEEN 1 AND 20)
);

-- CreateIndex
CREATE UNIQUE INDEX "GroupWaitlistEntry_bookingId_key" ON "GroupWaitlistEntry"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupWaitlistEntry_locationId_idempotencyKey_key" ON "GroupWaitlistEntry"("locationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "GroupWaitlistEntry_sessionId_status_createdAt_idx" ON "GroupWaitlistEntry"("sessionId", "status", "createdAt");

-- One waiting entry of a phone in a session; a guest who left may join again.
CREATE UNIQUE INDEX "GroupWaitlistEntry_waiting_phone_uq" ON "GroupWaitlistEntry"("sessionId", "phone") WHERE "status" = 'WAITING';

-- AddForeignKey
ALTER TABLE "GroupWaitlistEntry" ADD CONSTRAINT "GroupWaitlistEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "GroupSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupWaitlistEntry" ADD CONSTRAINT "GroupWaitlistEntry_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupWaitlistEntry" ADD CONSTRAINT "GroupWaitlistEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
