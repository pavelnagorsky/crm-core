-- One table for every channel people reach the platform through; it replaces the support requests and the feedback.
-- The old rows are not carried over.

-- Files of the old requests become unattached: the purge removes them from the database and the storage.
UPDATE "PrivateFile" SET "attachedAt" = NULL
WHERE "id" IN (SELECT "privateFileId" FROM "SupportRequestAttachment");

-- CreateEnum
CREATE TYPE "PlatformRequestChannel" AS ENUM ('QUESTION', 'SITE_FORM', 'TELEGRAM');

-- CreateEnum
CREATE TYPE "PlatformRequestStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'SPAM');

-- CreateEnum
CREATE TYPE "PlatformRequestKind" AS ENUM ('DEMO', 'MOVING');

-- CreateEnum
CREATE TYPE "PlatformRequestAuthor" AS ENUM ('CLIENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "PlatformRequestEventKind" AS ENUM ('CLIENT_WROTE', 'ANSWERED', 'CLOSED', 'REOPENED');

-- DropForeignKey
ALTER TABLE "SupportRequest" DROP CONSTRAINT "SupportRequest_userId_fkey";

-- DropForeignKey
ALTER TABLE "SupportRequestAttachment" DROP CONSTRAINT "SupportRequestAttachment_privateFileId_fkey";

-- DropForeignKey
ALTER TABLE "SupportRequestAttachment" DROP CONSTRAINT "SupportRequestAttachment_supportRequestId_fkey";

-- DropTable
DROP TABLE "Feedback";

-- DropTable
DROP TABLE "SupportRequest";

-- DropTable
DROP TABLE "SupportRequestAttachment";

-- DropEnum
DROP TYPE "FeedbackStatus";

-- DropEnum
DROP TYPE "SupportRequestStatus";

-- CreateTable
CREATE TABLE "PlatformRequest" (
    "id" TEXT NOT NULL,
    "channel" "PlatformRequestChannel" NOT NULL,
    "status" "PlatformRequestStatus" NOT NULL DEFAULT 'NEW',
    "userId" TEXT,
    "brandId" TEXT,
    "name" VARCHAR(200),
    "company" VARCHAR(255),
    "email" VARCHAR(254),
    "phone" VARCHAR(30),
    "message" VARCHAR(5000),
    "kind" "PlatformRequestKind",
    "telegramUserId" BIGINT,
    "telegramTopicId" VARCHAR(64),
    "telegramCase" INTEGER,
    "telegramTopicUrl" VARCHAR(300),
    "waitingSince" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "dismissedUserIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformRequestMessage" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "author" "PlatformRequestAuthor" NOT NULL,
    "text" VARCHAR(5000) NOT NULL,
    "emailMessageId" TEXT,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" VARCHAR(120),
    "deliveredAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),

    CONSTRAINT "PlatformRequestMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformRequestEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "kind" "PlatformRequestEventKind" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "eventKey" VARCHAR(120) NOT NULL,

    CONSTRAINT "PlatformRequestEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformRequestAttachment" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "privateFileId" TEXT NOT NULL,
    "position" SMALLINT NOT NULL,

    CONSTRAINT "PlatformRequestAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlatformRequest_status_createdAt_id_idx" ON "PlatformRequest"("status", "createdAt", "id");

-- CreateIndex
CREATE INDEX "PlatformRequest_createdAt_id_idx" ON "PlatformRequest"("createdAt", "id");

-- CreateIndex
CREATE INDEX "PlatformRequest_userId_idx" ON "PlatformRequest"("userId");

-- CreateIndex
CREATE INDEX "PlatformRequest_brandId_createdAt_idx" ON "PlatformRequest"("brandId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformRequest_telegramTopicId_telegramCase_key" ON "PlatformRequest"("telegramTopicId", "telegramCase");

-- CreateIndex
CREATE INDEX "PlatformRequestMessage_requestId_createdAt_idx" ON "PlatformRequestMessage"("requestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformRequestMessage_requestId_idempotencyKey_key" ON "PlatformRequestMessage"("requestId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformRequestEvent_eventKey_key" ON "PlatformRequestEvent"("eventKey");

-- CreateIndex
CREATE INDEX "PlatformRequestEvent_requestId_at_idx" ON "PlatformRequestEvent"("requestId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformRequestAttachment_privateFileId_key" ON "PlatformRequestAttachment"("privateFileId");

-- CreateIndex
CREATE INDEX "PlatformRequestAttachment_requestId_position_idx" ON "PlatformRequestAttachment"("requestId", "position");

-- AddForeignKey
ALTER TABLE "PlatformNote" ADD CONSTRAINT "PlatformNote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PlatformRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRequest" ADD CONSTRAINT "PlatformRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRequest" ADD CONSTRAINT "PlatformRequest_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRequestMessage" ADD CONSTRAINT "PlatformRequestMessage_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PlatformRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRequestEvent" ADD CONSTRAINT "PlatformRequestEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PlatformRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRequestAttachment" ADD CONSTRAINT "PlatformRequestAttachment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PlatformRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformRequestAttachment" ADD CONSTRAINT "PlatformRequestAttachment_privateFileId_fkey" FOREIGN KEY ("privateFileId") REFERENCES "PrivateFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PlatformRequest" ADD CONSTRAINT "PlatformRequest_message_check" CHECK (BTRIM("message") <> '');
ALTER TABLE "PlatformRequest" ADD CONSTRAINT "PlatformRequest_email_check"
  CHECK (BTRIM("email") <> '' AND "email" = LOWER("email"));
ALTER TABLE "PlatformRequest" ADD CONSTRAINT "PlatformRequest_resolvedAt_check"
  CHECK (("status" = 'RESOLVED') = ("resolvedAt" IS NOT NULL));
-- Whom the request is from: an address for a question, any contact for a form, a topic for Telegram.
ALTER TABLE "PlatformRequest" ADD CONSTRAINT "PlatformRequest_channel_check" CHECK (
  CASE "channel"
    WHEN 'QUESTION' THEN "email" IS NOT NULL AND "message" IS NOT NULL
    WHEN 'SITE_FORM' THEN "name" IS NOT NULL AND "kind" IS NOT NULL AND num_nonnulls("email", "phone") > 0
    ELSE num_nonnulls("telegramTopicId", "telegramCase", "telegramUserId") = 3
  END
);
ALTER TABLE "PlatformRequestMessage" ADD CONSTRAINT "PlatformRequestMessage_text_check" CHECK (BTRIM("text") <> '');
ALTER TABLE "PlatformRequestAttachment" ADD CONSTRAINT "PlatformRequestAttachment_position_check" CHECK ("position" >= 0);
