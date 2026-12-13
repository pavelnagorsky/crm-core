-- Mailings, «Рассылки и удержание» (docs/mailings-api.md, section 1): the interval of a service, the opt-out of a client, the
-- client of a mailing SMS (the delivery checks the opt-out before sending), the brand settings, scenarios,
-- campaigns, the journal of sent and skipped messages, the short links and the daily pass of a location. The enum
-- values come from 20261214120000_mailings_enums.

-- CreateEnum
CREATE TYPE "MailingScenarioType" AS ENUM ('REPEAT', 'LAPSED', 'BIRTHDAY');

-- CreateEnum
CREATE TYPE "MailingCampaignStatus" AS ENUM ('SCHEDULED', 'SENDING', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MailingSendStatus" AS ENUM ('QUEUED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "MailingSkipReason" AS ENUM ('OPTED_OUT', 'BANNED', 'RECENTLY_MESSAGED', 'HAS_FUTURE_BOOKING', 'NO_SMS_SERVICE', 'NO_BOOKING_PAGE', 'LOCATION_FILTERED');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "mailingsOptOutAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "repeatIntervalDays" SMALLINT;

-- AlterTable
ALTER TABLE "SmsMessage" ADD COLUMN     "clientId" TEXT;

-- CreateTable
CREATE TABLE "MailingSettings" (
    "brandId" TEXT NOT NULL,
    "frequencyDays" SMALLINT NOT NULL DEFAULT 3,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailingSettings_pkey" PRIMARY KEY ("brandId")
);

-- CreateTable
CREATE TABLE "MailingScenario" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "type" "MailingScenarioType" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "text" VARCHAR(300),
    "days" SMALLINT,
    "locationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "promotions" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailingScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailingCampaign" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" VARCHAR(201) NOT NULL,
    "filters" JSONB NOT NULL,
    "text" VARCHAR(300) NOT NULL,
    "promotions" JSONB NOT NULL DEFAULT '[]',
    "status" "MailingCampaignStatus" NOT NULL,
    "scheduledAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "queued" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MailingCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailingSend" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "scenario" "MailingScenarioType",
    "campaignId" TEXT,
    "occasionKey" VARCHAR(64) NOT NULL,
    "locationId" TEXT,
    "smsMessageId" TEXT,
    "linkCode" VARCHAR(16),
    "serviceId" TEXT,
    "status" "MailingSendStatus" NOT NULL,
    "skipReason" "MailingSkipReason",
    "sendAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailingSend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailingLink" (
    "code" VARCHAR(16) NOT NULL,
    "locationId" TEXT NOT NULL,
    "bookingPageId" TEXT,
    "serviceId" TEXT,
    "staffId" TEXT,
    "priceRuleId" TEXT,
    "utmCampaign" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailingLink_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "MailingPass" (
    "locationId" TEXT NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "queued" INTEGER NOT NULL,
    "skipped" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailingPass_pkey" PRIMARY KEY ("locationId","day")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailingScenario_brandId_type_key" ON "MailingScenario"("brandId", "type");

-- CreateIndex
CREATE INDEX "MailingCampaign_brandId_createdAt_idx" ON "MailingCampaign"("brandId", "createdAt");

-- CreateIndex
CREATE INDEX "MailingCampaign_status_scheduledAt_idx" ON "MailingCampaign"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "MailingCampaign_brandId_idempotencyKey_key" ON "MailingCampaign"("brandId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "MailingSend_smsMessageId_key" ON "MailingSend"("smsMessageId");

-- CreateIndex
CREATE INDEX "MailingSend_brandId_sendAt_idx" ON "MailingSend"("brandId", "sendAt");

-- CreateIndex
CREATE INDEX "MailingSend_brandId_clientId_status_sendAt_idx" ON "MailingSend"("brandId", "clientId", "status", "sendAt");

-- CreateIndex
CREATE INDEX "MailingSend_campaignId_status_idx" ON "MailingSend"("campaignId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MailingSend_clientId_scenario_occasionKey_key" ON "MailingSend"("clientId", "scenario", "occasionKey");

-- CreateIndex
CREATE UNIQUE INDEX "MailingSend_clientId_campaignId_key" ON "MailingSend"("clientId", "campaignId");

-- CreateIndex
CREATE INDEX "SmsMessage_clientId_kind_idx" ON "SmsMessage"("clientId", "kind");

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingSettings" ADD CONSTRAINT "MailingSettings_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingScenario" ADD CONSTRAINT "MailingScenario_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingCampaign" ADD CONSTRAINT "MailingCampaign_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingCampaign" ADD CONSTRAINT "MailingCampaign_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MailingCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_smsMessageId_fkey" FOREIGN KEY ("smsMessageId") REFERENCES "SmsMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingLink" ADD CONSTRAINT "MailingLink_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingLink" ADD CONSTRAINT "MailingLink_bookingPageId_fkey" FOREIGN KEY ("bookingPageId") REFERENCES "BookingPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailingPass" ADD CONSTRAINT "MailingPass_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Ranges the DTOs check, kept by the database too.
ALTER TABLE "Service" ADD CONSTRAINT "Service_repeatIntervalDays_check"
  CHECK ("repeatIntervalDays" IS NULL OR "repeatIntervalDays" BETWEEN 1 AND 365);
ALTER TABLE "MailingSettings" ADD CONSTRAINT "MailingSettings_frequencyDays_check"
  CHECK ("frequencyDays" BETWEEN 1 AND 30);
ALTER TABLE "MailingScenario" ADD CONSTRAINT "MailingScenario_days_check"
  CHECK (
    ("type" = 'REPEAT' AND "days" IS NULL)
    OR ("type" = 'LAPSED' AND "days" BETWEEN 14 AND 365)
    OR ("type" = 'BIRTHDAY' AND "days" BETWEEN 0 AND 14)
  );

-- A message belongs to a scenario or to a campaign, never both; a reason is set exactly for a skipped one.
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_source_check"
  CHECK (("scenario" IS NULL) <> ("campaignId" IS NULL));
ALTER TABLE "MailingSend" ADD CONSTRAINT "MailingSend_skip_reason_check"
  CHECK (("status" = 'SKIPPED') = ("skipReason" IS NOT NULL));

-- Only mailing messages carry a client.
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_client_kind_check"
  CHECK ("clientId" IS NULL OR "kind" IN ('MAILING_REPEAT', 'MAILING_LAPSED', 'MAILING_BIRTHDAY', 'MAILING_CAMPAIGN'));

-- The retention cron removes old links by their age.
CREATE INDEX "MailingLink_createdAt_idx" ON "MailingLink"("createdAt");
