-- CreateEnum
CREATE TYPE "SubscriptionPaymentPurpose" AS ENUM ('PLAN', 'AI_CLIENT_BOOKING');

-- CreateEnum
CREATE TYPE "AiAddonPaymentKind" AS ENUM ('PERIOD', 'UPGRADE');

-- CreateEnum
CREATE TYPE "ClientBotStatus" AS ENUM ('TESTING', 'ACTIVE', 'PAUSED', 'REPLACED');

-- CreateEnum
CREATE TYPE "ClientBotAuthor" AS ENUM ('CLIENT', 'BOT', 'STAFF');

-- CreateEnum
CREATE TYPE "ClientBotMessageStatus" AS ENUM ('RECEIVED', 'UNANSWERED', 'PENDING', 'SENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "ClientBotDraftStatus" AS ENUM ('READY', 'CONFIRMING', 'DONE', 'DROPPED');

-- CreateEnum
CREATE TYPE "ClientBotConversationStatus" AS ENUM ('WAITING', 'HUMAN', 'CLOSED');

-- AlterTable
ALTER TABLE "AiAllowanceUse" DROP CONSTRAINT "AiAllowanceUse_pkey",
ALTER COLUMN "period" SET DATA TYPE VARCHAR(36),
ADD CONSTRAINT "AiAllowanceUse_pkey" PRIMARY KEY ("brandId", "feature", "period");

-- AlterTable
ALTER TABLE "AiNotice" DROP CONSTRAINT "AiNotice_pkey",
ALTER COLUMN "subject" SET DATA TYPE VARCHAR(60),
ADD CONSTRAINT "AiNotice_pkey" PRIMARY KEY ("brandId", "feature", "kind", "subject");

-- AlterTable
ALTER TABLE "BillingSettings" ADD COLUMN     "aiClientDailySpendingLimit" INTEGER NOT NULL DEFAULT 20;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "clientBotId" TEXT,
ADD COLUMN     "clientNotReachedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN     "telegramSelfBooked" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSelfRescheduled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSeriesChanged" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSeriesEnded" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSeriesEnrolled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSeriesLeft" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSessionCancelled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramSessionStaffChanged" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramStaffCancelled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramStaffCreated" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramStaffRescheduled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "telegramWaitlistEnrolled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "LocationSmsReminder" ADD COLUMN     "telegram" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SubscriptionPayment" ADD COLUMN     "addonDialogs" INTEGER,
ADD COLUMN     "addonKind" "AiAddonPaymentKind",
ADD COLUMN     "addonPeriodIds" TEXT[],
ADD COLUMN     "purpose" "SubscriptionPaymentPurpose" NOT NULL DEFAULT 'PLAN',
ALTER COLUMN "planId" DROP NOT NULL,
ALTER COLUMN "planName" DROP NOT NULL,
ALTER COLUMN "billingPeriod" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ClientBot" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "telegramBotId" BIGINT NOT NULL,
    "username" VARCHAR(64) NOT NULL,
    "tokenCipher" VARCHAR(500) NOT NULL,
    "ownerUserId" TEXT,
    "status" "ClientBotStatus" NOT NULL DEFAULT 'TESTING',
    "brokenAt" TIMESTAMP(3),
    "errorCode" VARCHAR(64),
    "checkedAt" TIMESTAMP(3),
    "ownerLostAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "stopReason" VARCHAR(500),
    "activatedAt" TIMESTAMP(3),
    "replacedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotSettings" (
    "brandId" TEXT NOT NULL,
    "greeting" VARCHAR(300),
    "about" VARCHAR(2000),
    "aiEnabled" BOOLEAN NOT NULL DEFAULT true,
    "guestCapOff" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientBotSettings_pkey" PRIMARY KEY ("brandId")
);

-- CreateTable
CREATE TABLE "ClientBotLocation" (
    "locationId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,

    CONSTRAINT "ClientBotLocation_pkey" PRIMARY KEY ("locationId")
);

-- CreateTable
CREATE TABLE "ClientBotCreation" (
    "id" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "brandId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "telegramUserId" BIGINT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotCreation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotChat" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "telegramUserId" BIGINT NOT NULL,
    "name" VARCHAR(130) NOT NULL,
    "locationId" TEXT,
    "blockedAt" TIMESTAMP(3),
    "mutedAt" TIMESTAMP(3),
    "answerAt" TIMESTAMP(3),
    "asksAdminAt" TIMESTAMP(3),
    "namesDraftId" TEXT,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotPhone" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientId" TEXT,
    "linkedById" TEXT,

    CONSTRAINT "ClientBotPhone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotLink" (
    "code" VARCHAR(12) NOT NULL,
    "brandId" TEXT NOT NULL,
    "locationId" TEXT,
    "serviceId" TEXT,
    "staffId" TEXT,
    "bookingId" TEXT,
    "source" "TrafficSource",
    "expiresAt" TIMESTAMP(3),
    "usedByChatId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotLink_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "ClientBotBookingAccess" (
    "chatId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotBookingAccess_pkey" PRIMARY KEY ("chatId","bookingId")
);

-- CreateTable
CREATE TABLE "ClientBotMessage" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "author" "ClientBotAuthor" NOT NULL,
    "staffUserId" TEXT,
    "kind" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "text" VARCHAR(4000),
    "photoKey" VARCHAR(200),
    "bookingId" TEXT,
    "dialogId" TEXT,
    "telegramMessageId" INTEGER,
    "reminderKey" VARCHAR(64),
    "dedupeKey" VARCHAR(250),
    "sentHash" VARCHAR(64),
    "silent" BOOLEAN NOT NULL DEFAULT false,
    "status" "ClientBotMessageStatus" NOT NULL,
    "sendAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "busySince" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotDraft" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "status" "ClientBotDraftStatus" NOT NULL DEFAULT 'READY',
    "locationId" TEXT NOT NULL,
    "request" JSONB NOT NULL,
    "total" DECIMAL(10,2),
    "bookingId" TEXT,
    "idempotencyKey" VARCHAR(36) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotDialog" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "answers" INTEGER NOT NULL DEFAULT 0,
    "offTopic" INTEGER NOT NULL DEFAULT 0,
    "period" VARCHAR(36),
    "isGuest" BOOLEAN NOT NULL DEFAULT false,
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "returnedAt" TIMESTAMP(3),
    "isMutedBack" BOOLEAN NOT NULL DEFAULT false,
    "bookedAt" TIMESTAMP(3),

    CONSTRAINT "ClientBotDialog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotRequest" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "dialogId" TEXT NOT NULL,
    "status" "AssistantRequestStatus" NOT NULL DEFAULT 'QUEUED',
    "model" VARCHAR(120),
    "steps" INTEGER NOT NULL DEFAULT 0,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cost" DECIMAL(12,6) NOT NULL DEFAULT 0,
    "errorCode" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "sendingAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ClientBotRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotConversation" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "locationId" TEXT,
    "status" "ClientBotConversationStatus" NOT NULL DEFAULT 'WAITING',
    "staffUserId" TEXT,
    "waitingSince" TIMESTAMP(3),
    "lastStaffAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "ClientBotConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientBotReplyPrompt" (
    "linkId" TEXT NOT NULL,
    "messageId" INTEGER NOT NULL,
    "conversationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientBotReplyPrompt_pkey" PRIMARY KEY ("linkId","messageId")
);

-- CreateTable
CREATE TABLE "ClientBotGuestUse" (
    "brandId" TEXT NOT NULL,
    "period" VARCHAR(36) NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ClientBotGuestUse_pkey" PRIMARY KEY ("brandId","period")
);

-- CreateTable
CREATE TABLE "AiAddon" (
    "brandId" TEXT NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "trialStartedAt" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "trialUserId" TEXT,
    "customDialogs" INTEGER,
    "customPrice" DECIMAL(10,2),
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAddon_pkey" PRIMARY KEY ("brandId","feature")
);

-- CreateTable
CREATE TABLE "AiAddonPeriod" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "dialogs" INTEGER NOT NULL,
    "extra" INTEGER NOT NULL DEFAULT 0,
    "paymentId" TEXT,

    CONSTRAINT "AiAddonPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiPack" (
    "dialogs" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiPack_pkey" PRIMARY KEY ("dialogs")
);

-- CreateTable
CREATE TABLE "AiPackPrice" (
    "dialogs" INTEGER NOT NULL,
    "countryCode" VARCHAR(2) NOT NULL,
    "billingPeriod" "BillingPeriod" NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "AiPackPrice_pkey" PRIMARY KEY ("dialogs","countryCode","billingPeriod")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClientBot_telegramBotId_key" ON "ClientBot"("telegramBotId");

-- CreateIndex
CREATE INDEX "ClientBot_brandId_idx" ON "ClientBot"("brandId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBotCreation_tokenHash_key" ON "ClientBotCreation"("tokenHash");

-- CreateIndex
CREATE INDEX "ClientBotCreation_telegramUserId_idx" ON "ClientBotCreation"("telegramUserId");

-- CreateIndex
CREATE INDEX "ClientBotCreation_userId_idx" ON "ClientBotCreation"("userId");

-- CreateIndex
CREATE INDEX "ClientBotCreation_expiresAt_idx" ON "ClientBotCreation"("expiresAt");

-- CreateIndex
CREATE INDEX "ClientBotChat_botId_lastMessageAt_idx" ON "ClientBotChat"("botId", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBotChat_botId_telegramUserId_key" ON "ClientBotChat"("botId", "telegramUserId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBotPhone_chatId_key" ON "ClientBotPhone"("chatId");

-- CreateIndex
CREATE INDEX "ClientBotPhone_clientId_idx" ON "ClientBotPhone"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBotPhone_botId_phone_key" ON "ClientBotPhone"("botId", "phone");

-- CreateIndex
CREATE INDEX "ClientBotLink_brandId_locationId_idx" ON "ClientBotLink"("brandId", "locationId");

-- CreateIndex
CREATE INDEX "ClientBotLink_bookingId_idx" ON "ClientBotLink"("bookingId");

-- CreateIndex
CREATE INDEX "ClientBotLink_expiresAt_idx" ON "ClientBotLink"("expiresAt");

-- CreateIndex
CREATE INDEX "ClientBotBookingAccess_bookingId_idx" ON "ClientBotBookingAccess"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBotMessage_dedupeKey_key" ON "ClientBotMessage"("dedupeKey");

-- CreateIndex
CREATE INDEX "ClientBotMessage_chatId_createdAt_idx" ON "ClientBotMessage"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX "ClientBotMessage_bookingId_reminderKey_idx" ON "ClientBotMessage"("bookingId", "reminderKey");

-- CreateIndex
CREATE INDEX "ClientBotMessage_dialogId_idx" ON "ClientBotMessage"("dialogId");

-- CreateIndex
CREATE INDEX "ClientBotMessage_createdAt_idx" ON "ClientBotMessage"("createdAt");

-- CreateIndex
CREATE INDEX "ClientBotDraft_chatId_status_idx" ON "ClientBotDraft"("chatId", "status");

-- CreateIndex
CREATE INDEX "ClientBotDraft_createdAt_idx" ON "ClientBotDraft"("createdAt");

-- CreateIndex
CREATE INDEX "ClientBotDialog_chatId_startedAt_idx" ON "ClientBotDialog"("chatId", "startedAt");

-- CreateIndex
CREATE INDEX "ClientBotDialog_startedAt_idx" ON "ClientBotDialog"("startedAt");

-- CreateIndex
CREATE INDEX "ClientBotRequest_chatId_createdAt_idx" ON "ClientBotRequest"("chatId", "createdAt");

-- CreateIndex
CREATE INDEX "ClientBotRequest_dialogId_idx" ON "ClientBotRequest"("dialogId");

-- CreateIndex
CREATE INDEX "ClientBotRequest_status_createdAt_idx" ON "ClientBotRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ClientBotConversation_chatId_idx" ON "ClientBotConversation"("chatId");

-- CreateIndex
CREATE INDEX "ClientBotConversation_locationId_status_idx" ON "ClientBotConversation"("locationId", "status");

-- CreateIndex
CREATE INDEX "ClientBotConversation_createdAt_idx" ON "ClientBotConversation"("createdAt");

-- CreateIndex
CREATE INDEX "ClientBotReplyPrompt_conversationId_idx" ON "ClientBotReplyPrompt"("conversationId");

-- CreateIndex
CREATE INDEX "ClientBotReplyPrompt_createdAt_idx" ON "ClientBotReplyPrompt"("createdAt");

-- CreateIndex
CREATE INDEX "AiAddonPeriod_paymentId_idx" ON "AiAddonPeriod"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "AiAddonPeriod_brandId_feature_startsAt_key" ON "AiAddonPeriod"("brandId", "feature", "startsAt");

-- CreateIndex
CREATE INDEX "Booking_clientBotId_idx" ON "Booking"("clientBotId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_clientBotId_fkey" FOREIGN KEY ("clientBotId") REFERENCES "ClientBot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBot" ADD CONSTRAINT "ClientBot_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBot" ADD CONSTRAINT "ClientBot_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotSettings" ADD CONSTRAINT "ClientBotSettings_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotLocation" ADD CONSTRAINT "ClientBotLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotCreation" ADD CONSTRAINT "ClientBotCreation_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotCreation" ADD CONSTRAINT "ClientBotCreation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotChat" ADD CONSTRAINT "ClientBotChat_botId_fkey" FOREIGN KEY ("botId") REFERENCES "ClientBot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotChat" ADD CONSTRAINT "ClientBotChat_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotPhone" ADD CONSTRAINT "ClientBotPhone_botId_fkey" FOREIGN KEY ("botId") REFERENCES "ClientBot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotPhone" ADD CONSTRAINT "ClientBotPhone_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotPhone" ADD CONSTRAINT "ClientBotPhone_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotLink" ADD CONSTRAINT "ClientBotLink_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotLink" ADD CONSTRAINT "ClientBotLink_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotLink" ADD CONSTRAINT "ClientBotLink_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotBookingAccess" ADD CONSTRAINT "ClientBotBookingAccess_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotBookingAccess" ADD CONSTRAINT "ClientBotBookingAccess_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotMessage" ADD CONSTRAINT "ClientBotMessage_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotMessage" ADD CONSTRAINT "ClientBotMessage_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotMessage" ADD CONSTRAINT "ClientBotMessage_dialogId_fkey" FOREIGN KEY ("dialogId") REFERENCES "ClientBotDialog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotDraft" ADD CONSTRAINT "ClientBotDraft_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotDraft" ADD CONSTRAINT "ClientBotDraft_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotDialog" ADD CONSTRAINT "ClientBotDialog_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotRequest" ADD CONSTRAINT "ClientBotRequest_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotRequest" ADD CONSTRAINT "ClientBotRequest_dialogId_fkey" FOREIGN KEY ("dialogId") REFERENCES "ClientBotDialog"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotConversation" ADD CONSTRAINT "ClientBotConversation_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ClientBotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotConversation" ADD CONSTRAINT "ClientBotConversation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotConversation" ADD CONSTRAINT "ClientBotConversation_staffUserId_fkey" FOREIGN KEY ("staffUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotReplyPrompt" ADD CONSTRAINT "ClientBotReplyPrompt_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "TelegramLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotReplyPrompt" ADD CONSTRAINT "ClientBotReplyPrompt_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ClientBotConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBotGuestUse" ADD CONSTRAINT "ClientBotGuestUse_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAddon" ADD CONSTRAINT "AiAddon_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAddonPeriod" ADD CONSTRAINT "AiAddonPeriod_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAddonPeriod" ADD CONSTRAINT "AiAddonPeriod_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiPackPrice" ADD CONSTRAINT "AiPackPrice_dialogs_fkey" FOREIGN KEY ("dialogs") REFERENCES "AiPack"("dialogs") ON DELETE CASCADE ON UPDATE CASCADE;

-- One working bot of a brand and one being tested.
CREATE UNIQUE INDEX "ClientBot_working_key" ON "ClientBot" ("brandId") WHERE "status" IN ('ACTIVE', 'PAUSED');
CREATE UNIQUE INDEX "ClientBot_testing_key" ON "ClientBot" ("brandId") WHERE "status" = 'TESTING';

-- A repeated update of Telegram makes no second message.
CREATE UNIQUE INDEX "ClientBotMessage_received_key" ON "ClientBotMessage" ("chatId", "telegramMessageId") WHERE "author" = 'CLIENT';
CREATE INDEX "ClientBotMessage_unsent_idx" ON "ClientBotMessage" ("sendAt") WHERE "status" IN ('PENDING', 'SENDING');
CREATE INDEX "ClientBotChat_answerAt_idx" ON "ClientBotChat" ("answerAt") WHERE "answerAt" IS NOT NULL;

-- One answer of the AI and one open question to a person at a time.
CREATE UNIQUE INDEX "ClientBotRequest_active_key" ON "ClientBotRequest" ("chatId") WHERE "status" IN ('QUEUED', 'RUNNING', 'STOPPING');
CREATE UNIQUE INDEX "ClientBotConversation_open_key" ON "ClientBotConversation" ("chatId") WHERE "status" <> 'CLOSED';

-- One trial of a feature per owner.
CREATE UNIQUE INDEX "AiAddon_trial_user_key" ON "AiAddon" ("feature", "trialUserId") WHERE "trialUserId" IS NOT NULL;
ALTER TABLE "AiAddonPeriod" ADD CONSTRAINT "AiAddonPeriod_term_ck" CHECK ("endsAt" > "startsAt");

-- Every purpose of a payment has its own open request.
DROP INDEX "SubscriptionPayment_one_pending";
CREATE UNIQUE INDEX "SubscriptionPayment_one_pending" ON "SubscriptionPayment" ("subscriptionId", "purpose") WHERE "status" = 'PENDING';
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_plan_ck" CHECK (
  CASE "purpose"
    WHEN 'PLAN' THEN "planId" IS NOT NULL AND "planName" IS NOT NULL AND "billingPeriod" IS NOT NULL
    ELSE "addonDialogs" IS NOT NULL AND "addonKind" IS NOT NULL
  END
);

-- Packs on sale.
INSERT INTO "AiPack" ("dialogs", "updatedAt") VALUES (150, now()), (500, now());
INSERT INTO "AiPackPrice" ("dialogs", "countryCode", "billingPeriod", "currency", "amount") VALUES
  (150, 'BY', 'MONTH', 'BYN', 29), (150, 'BY', 'YEAR', 'BYN', 290),
  (500, 'BY', 'MONTH', 'BYN', 69), (500, 'BY', 'YEAR', 'BYN', 690);

-- «Клиент ждёт ответа» is on in Telegram by default; saved settings get it from scripts/client-waiting-topic.ts.
ALTER TABLE "StaffNotificationSettings" ALTER COLUMN "telegram" SET DEFAULT ARRAY['NEW', 'REQUESTED', 'REQUESTS_UNANSWERED', 'CHANGED', 'CANCELLED', 'REVIEW', 'SMS_FAILED', 'SMS_SERVICE', 'SMS_BALANCE', 'SUBSCRIPTION', 'CLIENT_WAITING']::"StaffNotificationTopic"[];

-- Cards of one question are redrawn together.
CREATE INDEX "TelegramCard_sourceId_idx" ON "TelegramCard"("sourceId");
