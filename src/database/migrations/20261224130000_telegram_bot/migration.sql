-- CreateEnum
CREATE TYPE "TelegramCardStatus" AS ENUM ('PENDING', 'SENT', 'CLOSED');

-- AlterTable
ALTER TABLE "StaffNotificationSettings" ADD COLUMN     "daySummary" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegram" "StaffNotificationTopic"[] DEFAULT ARRAY['NEW', 'REQUESTED', 'REQUESTS_UNANSWERED', 'CHANGED', 'CANCELLED', 'REVIEW', 'SMS_FAILED', 'SMS_SERVICE', 'SMS_BALANCE', 'SUBSCRIPTION']::"StaffNotificationTopic"[],
ADD COLUMN     "tomorrowSchedule" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "TelegramLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "chatId" BIGINT NOT NULL,
    "username" VARCHAR(64),
    "name" VARCHAR(130) NOT NULL,
    "currentBrandId" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramLinkToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedBy" BIGINT,

    CONSTRAINT "TelegramLinkToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramCard" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "dedupeKey" VARCHAR(250),
    "brandId" TEXT NOT NULL,
    "locationId" TEXT,
    "bookingId" TEXT,
    "sourceId" TEXT,
    "payload" JSONB NOT NULL,
    "messageId" INTEGER,
    "sentHash" VARCHAR(64),
    "silent" BOOLEAN NOT NULL DEFAULT false,
    "status" "TelegramCardStatus" NOT NULL DEFAULT 'PENDING',
    "sendAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelegramLink_userId_key" ON "TelegramLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramLink_telegramUserId_key" ON "TelegramLink"("telegramUserId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramLinkToken_tokenHash_key" ON "TelegramLinkToken"("tokenHash");

-- CreateIndex
CREATE INDEX "TelegramLinkToken_userId_idx" ON "TelegramLinkToken"("userId");

-- CreateIndex
CREATE INDEX "TelegramLinkToken_expiresAt_idx" ON "TelegramLinkToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramCard_dedupeKey_key" ON "TelegramCard"("dedupeKey");

-- CreateIndex
CREATE INDEX "TelegramCard_bookingId_idx" ON "TelegramCard"("bookingId");

-- CreateIndex
CREATE INDEX "TelegramCard_linkId_idx" ON "TelegramCard"("linkId");

-- CreateIndex
CREATE INDEX "TelegramCard_createdAt_idx" ON "TelegramCard"("createdAt");

-- AddForeignKey
ALTER TABLE "TelegramLink" ADD CONSTRAINT "TelegramLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramLink" ADD CONSTRAINT "TelegramLink_currentBrandId_fkey" FOREIGN KEY ("currentBrandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramLinkToken" ADD CONSTRAINT "TelegramLinkToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramCard" ADD CONSTRAINT "TelegramCard_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "TelegramLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramCard" ADD CONSTRAINT "TelegramCard_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

