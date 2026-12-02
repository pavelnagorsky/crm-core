-- Client SMS and email settings of a location, short links of bookings (docs/client-notifications-api.md).
-- The email reminder is gone; notifyClientOnStaffChanges moves into LocationClientNotifications.

-- CreateEnum
CREATE TYPE "SmsProviderKind" AS ENUM ('ROCKET_SMS', 'SMS_ASSISTENT');

-- CreateEnum
CREATE TYPE "SmsConnectionStatus" AS ENUM ('ACTIVE', 'AUTH_FAILED');

-- CreateEnum
CREATE TYPE "SmsMessageKind" AS ENUM ('SELF_BOOKED', 'SELF_RESCHEDULED', 'REQUEST_CONFIRMED', 'STAFF_CREATED', 'STAFF_RESCHEDULED', 'STAFF_CANCELLED', 'REMINDER', 'TEST');

-- CreateEnum
CREATE TYPE "SmsMessageStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'NOT_DELIVERED', 'FAILED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SmsReminderKind" AS ENUM ('DAYS_AT_TIME', 'HOURS_BEFORE');

-- AlterEnum
ALTER TYPE "ClientNoticeType" ADD VALUE 'CANCELLED';

-- DropIndex
DROP INDEX "Booking_reminderDueAt_idx";


-- AlterTable
ALTER TABLE "Booking" DROP COLUMN "reminderDueAt",
DROP COLUMN "reminderSentAt";

-- CreateTable
CREATE TABLE "BookingShortLink" (
    "code" VARCHAR(16) NOT NULL,
    "bookingId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingShortLink_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "SmsConnection" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "provider" "SmsProviderKind" NOT NULL,
    "login" VARCHAR(100) NOT NULL,
    "secret" VARCHAR(500) NOT NULL,
    "sender" VARCHAR(25),
    "status" "SmsConnectionStatus" NOT NULL DEFAULT 'ACTIVE',
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "connectedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmsConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationClientNotifications" (
    "locationId" TEXT NOT NULL,
    "emailStaffCreated" BOOLEAN NOT NULL DEFAULT true,
    "emailStaffRescheduled" BOOLEAN NOT NULL DEFAULT true,
    "emailStaffCancelled" BOOLEAN NOT NULL DEFAULT true,
    "smsSelfBooked" BOOLEAN NOT NULL DEFAULT false,
    "smsSelfRescheduled" BOOLEAN NOT NULL DEFAULT false,
    "smsRequestConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "smsStaffCreated" BOOLEAN NOT NULL DEFAULT false,
    "smsStaffRescheduled" BOOLEAN NOT NULL DEFAULT false,
    "smsStaffCancelled" BOOLEAN NOT NULL DEFAULT false,
    "textSelfBooked" VARCHAR(300),
    "textSelfRescheduled" VARCHAR(300),
    "textRequestConfirmed" VARCHAR(300),
    "textStaffCreated" VARCHAR(300),
    "textStaffRescheduled" VARCHAR(300),
    "textStaffCancelled" VARCHAR(300),
    "textReminder" VARCHAR(300),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LocationClientNotifications_pkey" PRIMARY KEY ("locationId")
);

-- CreateTable
CREATE TABLE "LocationSmsReminder" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "kind" "SmsReminderKind" NOT NULL,
    "days" INTEGER,
    "time" VARCHAR(5),
    "hours" INTEGER,

    CONSTRAINT "LocationSmsReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsMessage" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "bookingId" TEXT,
    "phone" VARCHAR(30) NOT NULL,
    "clientName" VARCHAR(201),
    "kind" "SmsMessageKind" NOT NULL,
    "reminderKey" VARCHAR(64),
    "text" VARCHAR(1000) NOT NULL,
    "segments" INTEGER NOT NULL,
    "provider" "SmsProviderKind" NOT NULL,
    "sender" VARCHAR(25),
    "providerMessageId" VARCHAR(64),
    "status" "SmsMessageStatus" NOT NULL,
    "errorCode" VARCHAR(50),
    "sendAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "jobId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmsMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingShortLink_bookingId_key" ON "BookingShortLink"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "SmsConnection_locationId_key" ON "SmsConnection"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "LocationSmsReminder_locationId_position_key" ON "LocationSmsReminder"("locationId", "position");

-- CreateIndex
CREATE INDEX "SmsMessage_locationId_createdAt_idx" ON "SmsMessage"("locationId", "createdAt");

-- CreateIndex
CREATE INDEX "SmsMessage_status_sendAt_idx" ON "SmsMessage"("status", "sendAt");

-- CreateIndex
CREATE INDEX "SmsMessage_bookingId_createdAt_idx" ON "SmsMessage"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SmsMessage_bookingId_reminderKey_key" ON "SmsMessage"("bookingId", "reminderKey");

-- AddForeignKey
ALTER TABLE "BookingShortLink" ADD CONSTRAINT "BookingShortLink_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsConnection" ADD CONSTRAINT "SmsConnection_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationClientNotifications" ADD CONSTRAINT "LocationClientNotifications_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationSmsReminder" ADD CONSTRAINT "LocationSmsReminder_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data: every location gets its settings row; staff-change emails keep the old switch.
INSERT INTO "LocationClientNotifications" ("locationId", "emailStaffCreated", "emailStaffRescheduled", "updatedAt")
SELECT "id", "notifyClientOnStaffChanges", "notifyClientOnStaffChanges", CURRENT_TIMESTAMP FROM "Location";

ALTER TABLE "Location" DROP COLUMN "notifyClientOnStaffChanges";

-- Online bookings wait for the salon by default (new locations).
ALTER TABLE "Location" ALTER COLUMN "isBookingConfirmationRequired" SET DEFAULT true;
