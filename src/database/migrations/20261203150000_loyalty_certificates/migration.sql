-- Loyalty stage 1: gift certificates, loyalty accounts and their journal (docs/loyalty-stage1-api.md).

-- CreateEnum
CREATE TYPE "LoyaltyAccountType" AS ENUM ('CERTIFICATE');

-- CreateEnum
CREATE TYPE "LoyaltyAccountStatus" AS ENUM ('ACTIVE', 'USED', 'EXPIRED', 'VOIDED');

-- CreateEnum
CREATE TYPE "LoyaltyEntryKind" AS ENUM ('ISSUE', 'REDEEM', 'REDEEM_REVERSAL', 'REFUND', 'CLIENT_LINKED', 'EXTEND', 'EXPIRE', 'VOID');

-- CreateEnum
CREATE TYPE "CertificateAmountType" AS ENUM ('FIXED', 'RANGE');

-- CreateEnum
CREATE TYPE "CertificateValidityUnit" AS ENUM ('DAY', 'MONTH');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditEntity" ADD VALUE 'CERTIFICATE_TEMPLATE';
ALTER TYPE "AuditEntity" ADD VALUE 'LOYALTY_ACCOUNT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_TEMPLATE_CREATED';
ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_TEMPLATE_UPDATED';
ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_TEMPLATE_DELETED';
ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_CLIENT_CHANGED';
ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_EXTENDED';
ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_VOIDED';
ALTER TYPE "AuditEvent" ADD VALUE 'CERTIFICATE_EXPIRED';

-- AlterEnum
ALTER TYPE "OrderItemType" ADD VALUE 'CERTIFICATE';

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'CERTIFICATE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SmsMessageKind" ADD VALUE 'CERTIFICATE_LINK';
ALTER TYPE "SmsMessageKind" ADD VALUE 'CERTIFICATE_REDEEMED';
ALTER TYPE "SmsMessageKind" ADD VALUE 'CERTIFICATE_EXPIRING';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "certificateCode" VARCHAR(7);

-- AlterTable
ALTER TABLE "Brand" ADD COLUMN     "lastCertificateNumber" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "legalAddress" VARCHAR(255),
ADD COLUMN     "legalName" VARCHAR(255),
ADD COLUMN     "taxId" VARCHAR(20);

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN     "emailCertificateExpiring" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailCertificateRedeemed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "smsCertificateExpiring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsCertificateRedeemed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "textCertificateExpiring" VARCHAR(300),
ADD COLUMN     "textCertificateLink" VARCHAR(300),
ADD COLUMN     "textCertificateRedeemed" VARCHAR(300);

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "accountId" TEXT;

-- AlterTable
ALTER TABLE "SmsMessage" ADD COLUMN     "accountId" TEXT;

-- CreateTable
CREATE TABLE "CertificateTemplate" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "amountType" "CertificateAmountType" NOT NULL,
    "amount" DECIMAL(10,2),
    "minAmount" DECIMAL(10,2),
    "maxAmount" DECIMAL(10,2),
    "validityValue" INTEGER NOT NULL,
    "validityUnit" "CertificateValidityUnit" NOT NULL,
    "forServices" BOOLEAN NOT NULL,
    "forProducts" BOOLEAN NOT NULL,
    "allLocations" BOOLEAN NOT NULL DEFAULT true,
    "terms" VARCHAR(1000) NOT NULL,
    "onSale" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CertificateTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CertificateTemplateLocation" (
    "templateId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,

    CONSTRAINT "CertificateTemplateLocation_pkey" PRIMARY KEY ("templateId","locationId")
);

-- CreateTable
CREATE TABLE "LoyaltyAccount" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "type" "LoyaltyAccountType" NOT NULL,
    "status" "LoyaltyAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "clientId" TEXT,
    "clientLinkedAt" TIMESTAMP(3),
    "templateId" TEXT,
    "code" VARCHAR(7),
    "serialNumber" INTEGER,
    "publicToken" VARCHAR(16),
    "name" VARCHAR(100) NOT NULL,
    "initialAmount" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "validUntil" DATE NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "forServices" BOOLEAN NOT NULL,
    "forProducts" BOOLEAN NOT NULL,
    "allLocations" BOOLEAN NOT NULL,
    "terms" VARCHAR(1000) NOT NULL,
    "soldLocationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "sellerStaffId" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "voidReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyAccountLocation" (
    "accountId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,

    CONSTRAINT "LoyaltyAccountLocation_pkey" PRIMARY KEY ("accountId","locationId")
);

-- CreateTable
CREATE TABLE "LoyaltyEntry" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "kind" "LoyaltyEntryKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "locationId" TEXT,
    "orderId" TEXT,
    "bookingId" TEXT,
    "paymentId" TEXT,
    "clientId" TEXT,
    "validUntilFrom" DATE,
    "validUntilTo" DATE,
    "reason" VARCHAR(500),
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "createdByName" VARCHAR(300) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CertificateTemplate_brandId_idx" ON "CertificateTemplate"("brandId");

-- CreateIndex
CREATE INDEX "CertificateTemplateLocation_locationId_idx" ON "CertificateTemplateLocation"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAccount_code_key" ON "LoyaltyAccount"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAccount_publicToken_key" ON "LoyaltyAccount"("publicToken");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAccount_orderItemId_key" ON "LoyaltyAccount"("orderItemId");

-- CreateIndex
CREATE INDEX "LoyaltyAccount_brandId_type_status_idx" ON "LoyaltyAccount"("brandId", "type", "status");

-- CreateIndex
CREATE INDEX "LoyaltyAccount_clientId_idx" ON "LoyaltyAccount"("clientId");

-- CreateIndex
CREATE INDEX "LoyaltyAccount_status_validUntil_idx" ON "LoyaltyAccount"("status", "validUntil");

-- CreateIndex
CREATE INDEX "LoyaltyAccount_templateId_idx" ON "LoyaltyAccount"("templateId");

-- CreateIndex
CREATE INDEX "LoyaltyAccount_orderId_idx" ON "LoyaltyAccount"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyAccount_brandId_serialNumber_key" ON "LoyaltyAccount"("brandId", "serialNumber");

-- CreateIndex
CREATE INDEX "LoyaltyAccountLocation_locationId_idx" ON "LoyaltyAccountLocation"("locationId");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_accountId_createdAt_idx" ON "LoyaltyEntry"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_kind_occurredAt_idx" ON "LoyaltyEntry"("kind", "occurredAt");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_locationId_occurredAt_idx" ON "LoyaltyEntry"("locationId", "occurredAt");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_orderId_idx" ON "LoyaltyEntry"("orderId");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_paymentId_idx" ON "LoyaltyEntry"("paymentId");

-- CreateIndex
CREATE INDEX "Payment_accountId_idx" ON "Payment"("accountId");

-- CreateIndex
CREATE INDEX "SmsMessage_accountId_kind_idx" ON "SmsMessage"("accountId", "kind");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertificateTemplate" ADD CONSTRAINT "CertificateTemplate_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertificateTemplateLocation" ADD CONSTRAINT "CertificateTemplateLocation_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CertificateTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertificateTemplateLocation" ADD CONSTRAINT "CertificateTemplateLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CertificateTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_soldLocationId_fkey" FOREIGN KEY ("soldLocationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_sellerStaffId_fkey" FOREIGN KEY ("sellerStaffId") REFERENCES "Staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccountLocation" ADD CONSTRAINT "LoyaltyAccountLocation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyAccountLocation" ADD CONSTRAINT "LoyaltyAccountLocation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SmsMessage" ADD CONSTRAINT "SmsMessage_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LoyaltyAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- New enum values cannot be used in the transaction that adds them, so the checks below
-- compare the text of "method".

-- A certificate payment record names its certificate; cash and card records name none.
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_certificate_account_check"
  CHECK (("method"::text = 'CERTIFICATE') = ("accountId" IS NOT NULL));

-- At most one active cash and one active card payment record per order, and one per certificate.
DROP INDEX "Payment_active_payment_method_key";
CREATE UNIQUE INDEX "Payment_active_payment_method_key" ON "Payment"("orderId", "method", COALESCE("accountId", ''))
  WHERE "type" = 'PAYMENT' AND "voidedAt" IS NULL;

-- The balance never goes below zero; a certificate always has its code, number and link.
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_balance_check" CHECK ("balance" >= 0);
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_initial_amount_check" CHECK ("initialAmount" > 0);
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_certificate_check"
  CHECK ("type" <> 'CERTIFICATE' OR ("code" IS NOT NULL AND "serialNumber" IS NOT NULL AND "publicToken" IS NOT NULL));

-- A template is spent on something, and its amount fields match its amount type.
ALTER TABLE "CertificateTemplate" ADD CONSTRAINT "CertificateTemplate_scope_check"
  CHECK ("forServices" OR "forProducts");
ALTER TABLE "CertificateTemplate" ADD CONSTRAINT "CertificateTemplate_amount_check"
  CHECK (
    ("amountType" = 'FIXED' AND "amount" > 0 AND "minAmount" IS NULL AND "maxAmount" IS NULL)
    OR ("amountType" = 'RANGE' AND "amount" IS NULL AND "minAmount" > 0 AND "maxAmount" > "minAmount")
  );
