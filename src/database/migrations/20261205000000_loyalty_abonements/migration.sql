-- Loyalty stage 3: abonements (docs/loyalty-stage3-api.md, section 1).

-- RenameEnum: the term unit is shared by certificates and abonements.
ALTER TYPE "CertificateValidityUnit" RENAME TO "ValidityUnit";

-- CreateEnum
CREATE TYPE "AbonementCounterMode" AS ENUM ('SHARED', 'PER_SERVICE');

-- CreateEnum
CREATE TYPE "AbonementStartMode" AS ENUM ('ON_SALE', 'ON_FIRST_VISIT');

-- CreateEnum
CREATE TYPE "AbonementChoiceMode" AS ENUM ('AUTO', 'NONE', 'ACCOUNT');

-- AlterEnum
ALTER TYPE "AuditEntity" ADD VALUE 'ABONEMENT_TEMPLATE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_TEMPLATE_CREATED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_TEMPLATE_UPDATED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_TEMPLATE_DELETED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_SETTINGS_UPDATED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_WRITTEN_OFF';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_FROZEN';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_CLIENT_CHANGED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_EXTENDED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_REFUNDED';
ALTER TYPE "AuditEvent" ADD VALUE 'ABONEMENT_EXPIRED';

-- AlterEnum
ALTER TYPE "LoyaltyAccountType" ADD VALUE 'ABONEMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'START';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'VISIT';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'VISIT_REVERSAL';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'WRITE_OFF';
ALTER TYPE "LoyaltyEntryKind" ADD VALUE 'FREEZE';

-- AlterEnum
ALTER TYPE "OrderItemType" ADD VALUE 'ABONEMENT';

-- AlterEnum
ALTER TYPE "PriceAdjustmentKind" ADD VALUE 'ABONEMENT';

-- AlterEnum
ALTER TYPE "SmsMessageKind" ADD VALUE 'ABONEMENT_EXPIRING';

-- AlterEnum
ALTER TYPE "StaffEarningSource" ADD VALUE 'LOYALTY_SALE';

-- AlterEnum
ALTER TYPE "StaffEarningType" ADD VALUE 'LOYALTY_SALE_COMMISSION';

-- AlterEnum
ALTER TYPE "StaffNotificationKind" ADD VALUE 'ABONEMENTS_EXPIRING';

-- DropIndex
DROP INDEX "LoyaltyAccount_brandId_serialNumber_key";

-- AlterTable
ALTER TABLE "BookingItem" ADD COLUMN     "abonementAccountId" TEXT,
ADD COLUMN     "abonementChoice" "AbonementChoiceMode",
ADD COLUMN     "abonementCounterId" TEXT,
ADD COLUMN     "abonementVisitPrice" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "Brand" ADD COLUMN     "abonementNoShowWritesOff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastAbonementNumber" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN     "emailAbonementExpiring" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "smsAbonementExpiring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "textAbonementExpiring" VARCHAR(300);

-- AlterTable
ALTER TABLE "LoyaltyAccount" ALTER COLUMN "validUntil" DROP NOT NULL,
ALTER COLUMN "forServices" DROP NOT NULL,
ALTER COLUMN "forProducts" DROP NOT NULL,
ALTER COLUMN "allLocations" DROP NOT NULL,
ALTER COLUMN "terms" DROP NOT NULL;

-- AlterTable
ALTER TABLE "LoyaltyEntry" ADD COLUMN     "bookingItemId" TEXT,
ADD COLUMN     "counterId" TEXT,
ADD COLUMN     "freezeId" TEXT,
ADD COLUMN     "value" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "StaffCompensationPlan" ADD COLUMN     "loyaltySaleCommissionPercent" DECIMAL(5,2);

-- CreateTable
CREATE TABLE "AbonementTemplate" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "counterMode" "AbonementCounterMode" NOT NULL,
    "visits" INTEGER,
    "validityValue" INTEGER NOT NULL,
    "validityUnit" "ValidityUnit" NOT NULL,
    "startMode" "AbonementStartMode" NOT NULL,
    "startWithinDays" INTEGER,
    "freezeMaxTimes" INTEGER NOT NULL DEFAULT 0,
    "freezeMaxDays" INTEGER NOT NULL DEFAULT 0,
    "onSale" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AbonementTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AbonementTemplateLine" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "visits" INTEGER,
    "sortOrder" INTEGER NOT NULL,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "AbonementTemplateLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AbonementTemplateLineService" (
    "lineId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "AbonementTemplateLineService_pkey" PRIMARY KEY ("lineId","serviceId")
);

-- CreateTable
CREATE TABLE "AbonementTemplateLevel" (
    "templateId" TEXT NOT NULL,
    "priceLevelId" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "AbonementTemplateLevel_pkey" PRIMARY KEY ("templateId","priceLevelId")
);

-- CreateTable
CREATE TABLE "AbonementDetails" (
    "accountId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "counterMode" "AbonementCounterMode" NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "startMode" "AbonementStartMode" NOT NULL,
    "startDeadline" DATE,
    "validFrom" DATE,
    "validityValue" INTEGER NOT NULL,
    "validityUnit" "ValidityUnit" NOT NULL,
    "freezeMaxTimes" INTEGER NOT NULL,
    "freezeMaxDays" INTEGER NOT NULL,

    CONSTRAINT "AbonementDetails_pkey" PRIMARY KEY ("accountId")
);

-- CreateTable
CREATE TABLE "AbonementNoShow" (
    "bookingItemId" TEXT NOT NULL,
    "writesOff" BOOLEAN NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AbonementNoShow_pkey" PRIMARY KEY ("bookingItemId")
);

-- CreateTable
CREATE TABLE "AbonementCounter" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "templateLineId" TEXT,
    "title" VARCHAR(100) NOT NULL,
    "initialVisits" INTEGER NOT NULL,
    "balance" INTEGER NOT NULL,
    "visitPrice" DECIMAL(10,2) NOT NULL,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "AbonementCounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AbonementFreeze" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "reason" VARCHAR(500),
    "endedEarlyAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdByName" VARCHAR(300) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AbonementFreeze_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AbonementTemplate_brandId_idx" ON "AbonementTemplate"("brandId");

-- CreateIndex
CREATE INDEX "AbonementTemplateLine_templateId_idx" ON "AbonementTemplateLine"("templateId");

-- CreateIndex
CREATE INDEX "AbonementTemplateLineService_serviceId_idx" ON "AbonementTemplateLineService"("serviceId");

-- CreateIndex
CREATE INDEX "AbonementTemplateLineService_locationId_idx" ON "AbonementTemplateLineService"("locationId");

-- CreateIndex
CREATE INDEX "AbonementTemplateLevel_priceLevelId_idx" ON "AbonementTemplateLevel"("priceLevelId");

-- CreateIndex
CREATE INDEX "AbonementDetails_templateId_idx" ON "AbonementDetails"("templateId");

-- CreateIndex
CREATE INDEX "AbonementCounter_accountId_idx" ON "AbonementCounter"("accountId");

-- CreateIndex
CREATE INDEX "AbonementCounter_templateLineId_idx" ON "AbonementCounter"("templateLineId");

-- CreateIndex
CREATE INDEX "AbonementFreeze_accountId_startDate_idx" ON "AbonementFreeze"("accountId", "startDate");

-- CreateIndex
CREATE INDEX "BookingItem_abonementCounterId_idx" ON "BookingItem"("abonementCounterId");

-- CreateIndex
CREATE INDEX "BookingItem_abonementAccountId_idx" ON "BookingItem"("abonementAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAccount_brandId_type_serialNumber_key" ON "LoyaltyAccount"("brandId", "type", "serialNumber");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_bookingItemId_idx" ON "LoyaltyEntry"("bookingItemId");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_counterId_idx" ON "LoyaltyEntry"("counterId");

-- AddForeignKey
ALTER TABLE "AbonementTemplate" ADD CONSTRAINT "AbonementTemplate_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementTemplateLine" ADD CONSTRAINT "AbonementTemplateLine_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AbonementTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementTemplateLineService" ADD CONSTRAINT "AbonementTemplateLineService_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "AbonementTemplateLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementTemplateLineService" ADD CONSTRAINT "AbonementTemplateLineService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementTemplateLineService" ADD CONSTRAINT "AbonementTemplateLineService_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementTemplateLevel" ADD CONSTRAINT "AbonementTemplateLevel_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AbonementTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementTemplateLevel" ADD CONSTRAINT "AbonementTemplateLevel_priceLevelId_fkey" FOREIGN KEY ("priceLevelId") REFERENCES "PriceLevel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementDetails" ADD CONSTRAINT "AbonementDetails_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementDetails" ADD CONSTRAINT "AbonementDetails_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AbonementTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementNoShow" ADD CONSTRAINT "AbonementNoShow_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementCounter" ADD CONSTRAINT "AbonementCounter_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementCounter" ADD CONSTRAINT "AbonementCounter_templateLineId_fkey" FOREIGN KEY ("templateLineId") REFERENCES "AbonementTemplateLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AbonementFreeze" ADD CONSTRAINT "AbonementFreeze_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_counterId_fkey" FOREIGN KEY ("counterId") REFERENCES "AbonementCounter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_bookingItemId_fkey" FOREIGN KEY ("bookingItemId") REFERENCES "BookingItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_freezeId_fkey" FOREIGN KEY ("freezeId") REFERENCES "AbonementFreeze"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_abonementAccountId_fkey" FOREIGN KEY ("abonementAccountId") REFERENCES "LoyaltyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_abonementCounterId_fkey" FOREIGN KEY ("abonementCounterId") REFERENCES "AbonementCounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks. New enum values cannot be used in the transaction that adds them: type checks compare text.

-- LoyaltyAccount by type: a certificate keeps all its columns; an abonement has an owner and a serial
-- number, no code, link, terms or scope, and a last day once its term started.
ALTER TABLE "LoyaltyAccount" DROP CONSTRAINT "LoyaltyAccount_certificate_check";
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_certificate_check"
  CHECK ("type"::text <> 'CERTIFICATE' OR (
    "code" IS NOT NULL AND "serialNumber" IS NOT NULL AND "publicToken" IS NOT NULL
    AND "validUntil" IS NOT NULL AND "terms" IS NOT NULL
    AND "forServices" IS NOT NULL AND "forProducts" IS NOT NULL AND "allLocations" IS NOT NULL
  ));
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_abonement_check"
  CHECK ("type"::text <> 'ABONEMENT' OR (
    "code" IS NULL AND "publicToken" IS NULL AND "terms" IS NULL
    AND "forServices" IS NULL AND "forProducts" IS NULL AND "allLocations" IS NULL
    AND "serialNumber" IS NOT NULL AND "clientId" IS NOT NULL
  ));

-- AbonementTemplate ranges.
ALTER TABLE "AbonementTemplate" ADD CONSTRAINT "AbonementTemplate_price_check"
  CHECK ("price" >= 1 AND "price" <= 100000);
ALTER TABLE "AbonementTemplate" ADD CONSTRAINT "AbonementTemplate_visits_check"
  CHECK (
    ("counterMode"::text = 'SHARED' AND "visits" BETWEEN 1 AND 200)
    OR ("counterMode"::text = 'PER_SERVICE' AND "visits" IS NULL)
  );
ALTER TABLE "AbonementTemplate" ADD CONSTRAINT "AbonementTemplate_validity_check"
  CHECK (
    ("validityUnit"::text = 'DAY' AND "validityValue" BETWEEN 1 AND 1095)
    OR ("validityUnit"::text = 'MONTH' AND "validityValue" BETWEEN 1 AND 36)
  );
ALTER TABLE "AbonementTemplate" ADD CONSTRAINT "AbonementTemplate_start_check"
  CHECK (
    ("startMode"::text = 'ON_FIRST_VISIT' AND "startWithinDays" BETWEEN 1 AND 365)
    OR ("startMode"::text = 'ON_SALE' AND "startWithinDays" IS NULL)
  );
ALTER TABLE "AbonementTemplate" ADD CONSTRAINT "AbonementTemplate_freeze_check"
  CHECK (
    ("freezeMaxTimes" = 0 AND "freezeMaxDays" = 0)
    OR ("freezeMaxTimes" BETWEEN 1 AND 12 AND "freezeMaxDays" BETWEEN 1 AND 365)
  );
ALTER TABLE "AbonementTemplateLine" ADD CONSTRAINT "AbonementTemplateLine_visits_check"
  CHECK ("visits" IS NULL OR "visits" BETWEEN 1 AND 200);

-- Sold abonement.
ALTER TABLE "AbonementDetails" ADD CONSTRAINT "AbonementDetails_start_check"
  CHECK ("startMode"::text <> 'ON_FIRST_VISIT' OR "validFrom" IS NOT NULL OR "startDeadline" IS NOT NULL);
ALTER TABLE "AbonementCounter" ADD CONSTRAINT "AbonementCounter_balance_check"
  CHECK ("balance" >= 0 AND "initialVisits" > 0);
ALTER TABLE "AbonementFreeze" ADD CONSTRAINT "AbonementFreeze_dates_check"
  CHECK ("endDate" >= "startDate" - 1 AND "days" >= 0);

-- A booking item goes by an abonement with its counter and visit price, all three or none.
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_abonement_check"
  CHECK (
    ("abonementAccountId" IS NULL AND "abonementCounterId" IS NULL AND "abonementVisitPrice" IS NULL)
    OR ("abonementAccountId" IS NOT NULL AND "abonementCounterId" IS NOT NULL AND "abonementVisitPrice" IS NOT NULL)
  );

-- Seller commission percent.
ALTER TABLE "StaffCompensationPlan" ADD CONSTRAINT "StaffCompensationPlan_loyalty_sale_commission_check"
  CHECK ("loyaltySaleCommissionPercent" IS NULL OR ("loyaltySaleCommissionPercent" >= 0 AND "loyaltySaleCommissionPercent" <= 100));
