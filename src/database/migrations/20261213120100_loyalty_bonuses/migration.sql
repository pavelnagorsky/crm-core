-- Loyalty stage 2, bonuses, levels and referrals (docs/loyalty-stage2-api.md, section 1). The enum
-- values come from 20261213120000_loyalty_bonuses_enums.

-- CreateEnum
CREATE TYPE "LoyaltyRewardType" AS ENUM ('BONUS', 'DISCOUNT');

-- CreateEnum
CREATE TYPE "LoyaltyPurchaseSource" AS ENUM ('BOOKING', 'ORDER');

-- CreateEnum
CREATE TYPE "ReferralRewardState" AS ENUM ('PENDING', 'GRANTED', 'NOT_NEW', 'LIMIT_REACHED', 'PROGRAM_OFF');

-- CreateEnum
CREATE TYPE "BonusSpendScope" AS ENUM ('SERVICES', 'SERVICES_AND_PRODUCTS');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "referralRewardState" "ReferralRewardState",
ADD COLUMN     "referredAt" TIMESTAMP(3),
ADD COLUMN     "referredById" TEXT;

-- AlterTable
ALTER TABLE "LocationClientNotifications" ADD COLUMN     "emailBonusEarned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "emailBonusExpiring" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailBonusReferral" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailLevelExpiring" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailLevelUp" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "smsBonusEarned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsBonusExpiring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsBonusReferral" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsLevelExpiring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsLevelUp" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "textBonusEarned" VARCHAR(300),
ADD COLUMN     "textBonusExpiring" VARCHAR(300),
ADD COLUMN     "textBonusReferral" VARCHAR(300),
ADD COLUMN     "textLevelExpiring" VARCHAR(300),
ADD COLUMN     "textLevelUp" VARCHAR(300);

-- AlterTable
ALTER TABLE "LoyaltyAccount" ADD COLUMN     "lastActivityOn" DATE,
ADD COLUMN     "levelId" TEXT,
ADD COLUMN     "levelNoticeFor" DATE,
ADD COLUMN     "levelReachedOn" DATE,
ADD COLUMN     "levelReviewOn" DATE;

-- AlterTable
ALTER TABLE "LoyaltyEntry" ADD COLUMN     "purchaseId" TEXT,
ADD COLUMN     "referredClientId" TEXT,
ADD COLUMN     "requestedAmount" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "LoyaltyBonusProgram" (
    "brandId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "enabledAt" TIMESTAMP(3),
    "countPurchasesFrom" DATE NOT NULL,
    "maxPaymentPercent" INTEGER NOT NULL,
    "bonusSpendScope" "BonusSpendScope" NOT NULL DEFAULT 'SERVICES',
    "earnOnPrepaidSales" BOOLEAN NOT NULL DEFAULT true,
    "expiryDays" INTEGER,
    "welcomeBonus" INTEGER NOT NULL,
    "referralBonus" INTEGER NOT NULL,
    "referralMonthlyLimit" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyBonusProgram_pkey" PRIMARY KEY ("brandId")
);

-- CreateTable
CREATE TABLE "LoyaltyLevel" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "threshold" DECIMAL(12,2) NOT NULL,
    "rewardType" "LoyaltyRewardType" NOT NULL,
    "servicesPercent" DECIMAL(5,2) NOT NULL,
    "productsPercent" DECIMAL(5,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyPurchase" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "source" "LoyaltyPurchaseSource" NOT NULL,
    "bookingId" TEXT,
    "orderId" TEXT,
    "locationId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL,
    "servicesAmount" DECIMAL(12,2) NOT NULL,
    "prepaidAmount" DECIMAL(12,2) NOT NULL,
    "productsAmount" DECIMAL(12,2) NOT NULL,
    "nonMoneyAmount" DECIMAL(12,2) NOT NULL,
    "spendAmount" DECIMAL(12,2) NOT NULL,
    "levelId" TEXT,
    "levelName" VARCHAR(40),
    "rewardType" "LoyaltyRewardType",
    "servicesPercent" DECIMAL(5,2),
    "productsPercent" DECIMAL(5,2),
    "earnsOnPrepaid" BOOLEAN,
    "bonusTarget" INTEGER NOT NULL DEFAULT 0,
    "bonusForgiven" INTEGER NOT NULL DEFAULT 0,
    "earnedEventAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltyPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyLevel_brandId_sortOrder_key" ON "LoyaltyLevel"("brandId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyPurchase_bookingId_key" ON "LoyaltyPurchase"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyPurchase_orderId_key" ON "LoyaltyPurchase"("orderId");

-- CreateIndex
CREATE INDEX "LoyaltyPurchase_clientId_occurredAt_idx" ON "LoyaltyPurchase"("clientId", "occurredAt");

-- CreateIndex
CREATE INDEX "LoyaltyPurchase_brandId_occurredAt_idx" ON "LoyaltyPurchase"("brandId", "occurredAt");

-- CreateIndex
CREATE INDEX "Client_referredById_idx" ON "Client"("referredById");

-- CreateIndex
CREATE INDEX "LoyaltyAccount_levelId_idx" ON "LoyaltyAccount"("levelId");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_purchaseId_idx" ON "LoyaltyEntry"("purchaseId");

-- CreateIndex
CREATE INDEX "LoyaltyEntry_referredClientId_idx" ON "LoyaltyEntry"("referredClientId");

-- AddForeignKey
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "LoyaltyLevel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "LoyaltyPurchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyEntry" ADD CONSTRAINT "LoyaltyEntry_referredClientId_fkey" FOREIGN KEY ("referredClientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyBonusProgram" ADD CONSTRAINT "LoyaltyBonusProgram_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyLevel" ADD CONSTRAINT "LoyaltyLevel_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "LoyaltyBonusProgram"("brandId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyPurchase" ADD CONSTRAINT "LoyaltyPurchase_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyPurchase" ADD CONSTRAINT "LoyaltyPurchase_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks.

-- A bonus account belongs to a client and counts whole bonuses; level columns are a bonus account's only.
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_bonus_check"
  CHECK ("type" <> 'BONUS' OR ("clientId" IS NOT NULL AND "balance" = trunc("balance")));
ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_level_check"
  CHECK (
    "type" = 'BONUS'
    OR (
      "levelId" IS NULL AND "levelReachedOn" IS NULL AND "levelReviewOn" IS NULL
      AND "lastActivityOn" IS NULL AND "levelNoticeFor" IS NULL
    )
  );

-- One bonus account per client of a brand.
CREATE UNIQUE INDEX "LoyaltyAccount_bonus_client_key" ON "LoyaltyAccount"("brandId", "clientId")
  WHERE "type" = 'BONUS';

-- A certificate or bonus payment record names its account; cash and card records name none.
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_certificate_account_check";
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_account_check"
  CHECK (("method" IN ('CERTIFICATE', 'BONUS')) = ("accountId" IS NOT NULL));

-- Bonus payments are whole bonuses.
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_bonus_amount_check"
  CHECK ("method" <> 'BONUS' OR "amount" = trunc("amount"));

-- A client is not their own referrer.
ALTER TABLE "Client" ADD CONSTRAINT "Client_referred_by_check"
  CHECK ("referredById" IS NULL OR "referredById" <> "id");

-- Program ranges.
ALTER TABLE "LoyaltyBonusProgram" ADD CONSTRAINT "LoyaltyBonusProgram_ranges_check"
  CHECK (
    "maxPaymentPercent" BETWEEN 1 AND 100
    AND ("expiryDays" IS NULL OR "expiryDays" BETWEEN 30 AND 1095)
    AND "welcomeBonus" BETWEEN 0 AND 100000
    AND "referralBonus" BETWEEN 0 AND 100000
    AND ("referralMonthlyLimit" IS NULL OR "referralMonthlyLimit" BETWEEN 1 AND 100)
  );

-- Level ranges; the first level starts at 0. The order of thresholds is checked by the service: a save
-- moves sortOrder through free values, so the range of sortOrder is not checked here.
ALTER TABLE "LoyaltyLevel" ADD CONSTRAINT "LoyaltyLevel_ranges_check"
  CHECK (
    "sortOrder" >= 0
    AND "threshold" BETWEEN 0 AND 10000000
    AND ("sortOrder" <> 0 OR "threshold" = 0)
    AND "servicesPercent" BETWEEN 0 AND 100
    AND "productsPercent" BETWEEN 0 AND 100
  );

-- A purchase names exactly its source; amounts are never negative.
ALTER TABLE "LoyaltyPurchase" ADD CONSTRAINT "LoyaltyPurchase_source_check"
  CHECK (
    ("source" = 'BOOKING' AND "bookingId" IS NOT NULL AND "orderId" IS NULL)
    OR ("source" = 'ORDER' AND "orderId" IS NOT NULL AND "bookingId" IS NULL)
  );
ALTER TABLE "LoyaltyPurchase" ADD CONSTRAINT "LoyaltyPurchase_amounts_check"
  CHECK (
    "servicesAmount" >= 0 AND "prepaidAmount" >= 0 AND "prepaidAmount" <= "servicesAmount"
    AND "productsAmount" >= 0 AND "nonMoneyAmount" >= 0 AND "spendAmount" >= 0
    AND ("active" OR "spendAmount" = 0)
    AND "bonusTarget" >= 0 AND "bonusForgiven" >= 0
  );
