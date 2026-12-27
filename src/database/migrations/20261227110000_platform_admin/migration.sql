-- CreateEnum
CREATE TYPE "PlatformBusinessStage" AS ENUM ('NOT_LAUNCHED', 'STARTING', 'WORKING', 'QUIET');

-- CreateEnum
CREATE TYPE "PlatformFeature" AS ENUM ('ONLINE_BOOKING', 'SMS', 'BONUSES', 'CERTIFICATES', 'MAILINGS', 'SALES', 'INVENTORY', 'PAYROLL', 'GROUP_CLASSES', 'RENTAL', 'CLIENT_BOT', 'STAFF_BOT', 'AI_AGENT');

-- CreateEnum
CREATE TYPE "PlatformLeaveReason" AS ENUM ('EXPENSIVE', 'MISSING_FEATURE', 'CLOSED', 'COMPETITOR', 'NO_ANSWER', 'OTHER');

-- CreateEnum
CREATE TYPE "PlatformAttentionReason" AS ENUM ('PAYMENT_REQUESTED', 'PAYMENT_WAITING', 'PAYMENT_OVERDUE', 'NETWORK_REQUESTED', 'REQUEST_NEW', 'REQUEST_WAITING', 'FOLLOW_UP', 'ACCESS_ENDING', 'ACCESS_ENDED', 'NO_BUSINESS', 'NOT_LAUNCHED', 'NO_BOOKINGS', 'QUIET', 'NEEDS_NETWORK', 'OVER_LIMIT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SubscriptionEventType" ADD VALUE 'PAYMENT_DETAILS_SENT';
ALTER TYPE "SubscriptionEventType" ADD VALUE 'CUSTOM_PLAN_CLOSED';

-- AlterTable
ALTER TABLE "SubscriptionPayment" ADD COLUMN     "detailsSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PlatformBusinessState" (
    "brandId" TEXT NOT NULL,
    "stage" "PlatformBusinessStage" NOT NULL,
    "stageSince" TIMESTAMP(3) NOT NULL,
    "launchedAt" TIMESTAMP(3),
    "firstActivityAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3),
    "everWorked" BOOLEAN NOT NULL DEFAULT false,
    "bookings30" INTEGER NOT NULL DEFAULT 0,
    "sales30" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformBusinessState_pkey" PRIMARY KEY ("brandId")
);

-- CreateTable
CREATE TABLE "PlatformActivityDaily" (
    "brandId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "bookings" INTEGER NOT NULL,
    "online" INTEGER NOT NULL,
    "sales" INTEGER NOT NULL,

    CONSTRAINT "PlatformActivityDaily_pkey" PRIMARY KEY ("brandId","day")
);

-- CreateTable
CREATE TABLE "PlatformFeatureDaily" (
    "brandId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "feature" "PlatformFeature" NOT NULL,
    "uses" INTEGER NOT NULL,

    CONSTRAINT "PlatformFeatureDaily_pkey" PRIMARY KEY ("brandId","day","feature")
);

-- CreateTable
CREATE TABLE "PlatformBusinessProfile" (
    "brandId" TEXT NOT NULL,
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "heardFrom" VARCHAR(200),
    "contactName" VARCHAR(200),
    "contactPhone" VARCHAR(30),
    "notRenewingAt" TIMESTAMP(3),
    "notRenewReason" "PlatformLeaveReason",
    "notRenewNote" VARCHAR(500),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformBusinessProfile_pkey" PRIMARY KEY ("brandId")
);

-- CreateTable
CREATE TABLE "PlatformNote" (
    "id" TEXT NOT NULL,
    "brandId" TEXT,
    "userId" TEXT,
    "requestId" TEXT,
    "text" VARCHAR(10000) NOT NULL,
    "followUpOn" DATE,
    "followedAt" TIMESTAMP(3),
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSnooze" (
    "subjectId" TEXT NOT NULL,
    "reason" "PlatformAttentionReason" NOT NULL,
    "marker" VARCHAR(64) NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformSnooze_pkey" PRIMARY KEY ("subjectId","reason")
);

-- CreateIndex
CREATE INDEX "PlatformBusinessState_stage_idx" ON "PlatformBusinessState"("stage");

-- CreateIndex
CREATE INDEX "PlatformActivityDaily_day_idx" ON "PlatformActivityDaily"("day");

-- CreateIndex
CREATE INDEX "PlatformFeatureDaily_day_feature_idx" ON "PlatformFeatureDaily"("day", "feature");

-- CreateIndex
CREATE INDEX "PlatformNote_brandId_createdAt_idx" ON "PlatformNote"("brandId", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformNote_userId_createdAt_idx" ON "PlatformNote"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformNote_requestId_createdAt_idx" ON "PlatformNote"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_createdAt_idx" ON "Booking"("createdAt");

-- CreateIndex
CREATE INDEX "SmsMessage_createdAt_id_idx" ON "SmsMessage"("createdAt", "id");

-- AddForeignKey
ALTER TABLE "PlatformBusinessState" ADD CONSTRAINT "PlatformBusinessState_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformActivityDaily" ADD CONSTRAINT "PlatformActivityDaily_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformFeatureDaily" ADD CONSTRAINT "PlatformFeatureDaily_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformBusinessProfile" ADD CONSTRAINT "PlatformBusinessProfile_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformNote" ADD CONSTRAINT "PlatformNote_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformNote" ADD CONSTRAINT "PlatformNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A direct sale is an order without a visit.
CREATE INDEX "Order_direct_createdAt_idx" ON "Order"("createdAt") WHERE "bookingId" IS NULL;

ALTER TABLE "PlatformNote" ADD CONSTRAINT "PlatformNote_subject_ck"
  CHECK (num_nonnulls("brandId", "userId", "requestId") = 1);
