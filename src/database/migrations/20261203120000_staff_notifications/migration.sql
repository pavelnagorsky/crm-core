-- Staff notifications: the bell feed with its delivery queue and the «Мои» settings (docs/staff-notifications-api.md).

-- CreateEnum
CREATE TYPE "StaffNotificationEvent" AS ENUM ('BOOKING_CREATED', 'BOOKING_REQUESTED', 'BOOKING_CHANGED', 'BOOKING_CANCELLED', 'BOOKING_UNASSIGNED', 'BOOKING_CONFIRMED_BY_CLIENT', 'REVIEW_CREATED', 'SMS_FAILED', 'SMS_SERVICE_FAILED');

-- CreateEnum
CREATE TYPE "StaffNotificationTopic" AS ENUM ('NEW', 'REQUESTED', 'CHANGED', 'CANCELLED', 'CLIENT_CONFIRMED', 'REVIEW', 'SMS_FAILED', 'SMS_SERVICE');

-- CreateEnum
CREATE TYPE "StaffNotificationScope" AS ENUM ('ALL', 'OWN');

-- AlterTable: staff hear about an SMS service breakdown once
ALTER TABLE "SmsConnection" ADD COLUMN "failureNotifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "StaffNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "event" "StaffNotificationEvent",
    "byClient" BOOLEAN NOT NULL DEFAULT false,
    "bookingId" TEXT,
    "reviewId" TEXT,
    "payload" JSONB NOT NULL,
    "coalesce" BOOLEAN NOT NULL DEFAULT false,
    "baseline" JSONB,
    "deliverAt" TIMESTAMP(3) NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffNotificationSettings" (
    "userId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "scope" "StaffNotificationScope" NOT NULL,
    "inApp" "StaffNotificationTopic"[],
    "email" "StaffNotificationTopic"[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffNotificationSettings_pkey" PRIMARY KEY ("userId","locationId")
);

-- CreateIndex
CREATE INDEX "StaffNotification_userId_locationId_deliveredAt_idx" ON "StaffNotification"("userId", "locationId", "deliveredAt");

-- CreateIndex
CREATE INDEX "StaffNotification_userId_bookingId_idx" ON "StaffNotification"("userId", "bookingId");

-- CreateIndex
CREATE INDEX "StaffNotification_deliverAt_idx" ON "StaffNotification"("deliverAt");

-- CreateIndex
CREATE INDEX "StaffNotification_createdAt_idx" ON "StaffNotification"("createdAt");

-- CreateIndex
CREATE INDEX "StaffNotificationSettings_locationId_idx" ON "StaffNotificationSettings"("locationId");

-- AddForeignKey
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNotificationSettings" ADD CONSTRAINT "StaffNotificationSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffNotificationSettings" ADD CONSTRAINT "StaffNotificationSettings_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

