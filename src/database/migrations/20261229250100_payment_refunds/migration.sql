-- CreateEnum
CREATE TYPE "MoneyResolution" AS ENUM ('REFUNDED', 'APPLIED', 'RECORDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PaymentRefundReason" AS ENUM ('REMAINDER', 'MISTAKE', 'NO_ACCESS', 'NOT_APPLIED', 'OUTSIDE', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentRefundAccess" AS ENUM ('KEEP', 'MONTH_END', 'REMOVE');

-- CreateEnum
CREATE TYPE "PaymentRefundState" AS ENUM ('PENDING', 'SUCCEEDED', 'DECLINED');

-- AlterTable
ALTER TABLE "ProviderTransaction" ADD COLUMN     "note" VARCHAR(2000),
ADD COLUMN     "resolution" "MoneyResolution",
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedById" TEXT;

-- AlterTable
ALTER TABLE "SubscriptionPayment" ADD COLUMN     "upgradedFrom" JSONB;

-- AlterTable
ALTER TABLE "AiAddonPeriod" ADD COLUMN     "giftedDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "monthlyPrice" DECIMAL(10,2);

-- CreateTable
CREATE TABLE "SubscriptionPeriod" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "monthlyPrice" DECIMAL(10,2),
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRefund" (
    "id" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(64) NOT NULL,
    "paymentId" TEXT NOT NULL,
    "transactionId" TEXT,
    "refundTransactionId" TEXT,
    "operationId" TEXT,
    "state" "PaymentRefundState" NOT NULL DEFAULT 'PENDING',
    "reason" "PaymentRefundReason" NOT NULL,
    "access" "PaymentRefundAccess" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "calculation" JSONB NOT NULL,
    "comment" VARCHAR(2000),
    "requestedOn" DATE NOT NULL,
    "reference" VARCHAR(255),
    "endsBefore" TIMESTAMP(3),
    "endsAfter" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubscriptionPeriod_paymentId_idx" ON "SubscriptionPeriod"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPeriod_subscriptionId_startsAt_key" ON "SubscriptionPeriod"("subscriptionId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_idempotencyKey_key" ON "PaymentRefund"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_refundTransactionId_key" ON "PaymentRefund"("refundTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_operationId_key" ON "PaymentRefund"("operationId");

-- CreateIndex
CREATE INDEX "PaymentRefund_paymentId_idx" ON "PaymentRefund"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentRefund_transactionId_idx" ON "PaymentRefund"("transactionId");

-- CreateIndex
CREATE INDEX "PaymentRefund_state_finishedAt_idx" ON "PaymentRefund"("state", "finishedAt");

-- AddForeignKey
ALTER TABLE "SubscriptionPeriod" ADD CONSTRAINT "SubscriptionPeriod_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPeriod" ADD CONSTRAINT "SubscriptionPeriod_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "ProviderTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_refundTransactionId_fkey" FOREIGN KEY ("refundTransactionId") REFERENCES "ProviderTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProviderOperation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionPeriod" ADD CONSTRAINT "SubscriptionPeriod_dates_ck" CHECK ("endsAt" > "startsAt");
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_amount_ck" CHECK ("amount" > 0);
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_finished_ck" CHECK (("state" = 'PENDING') = ("finishedAt" IS NULL));
ALTER TABLE "ProviderTransaction" ADD CONSTRAINT "ProviderTransaction_resolution_ck" CHECK (("resolution" IS NULL) = ("resolvedAt" IS NULL));
CREATE UNIQUE INDEX "PaymentRefund_one_pending" ON "PaymentRefund"("paymentId") WHERE "state" = 'PENDING';

-- Which payment paid for which days, by the payments there are: the next one cuts the one before, the last one ends with
-- the subscription. A year is counted by the price of a month that was in force when it was paid.
WITH paid AS (
  SELECT p.*,
    LEAD(p."periodStart") OVER chain AS "nextStart",
    s."paidUntil"
  FROM "SubscriptionPayment" p
  JOIN "Subscription" s ON s."id" = p."subscriptionId"
  WHERE p."purpose" = 'PLAN' AND p."status" = 'PAID' AND p."periodStart" IS NOT NULL AND s."paidUntil" IS NOT NULL
  WINDOW chain AS (PARTITION BY p."subscriptionId" ORDER BY p."periodStart", p."paidAt", p."number")
), spans AS (
  SELECT paid.*,
    CASE WHEN "nextStart" IS NULL THEN "paidUntil" ELSE LEAST("periodEnd", "nextStart", "paidUntil") END AS "spanEnd"
  FROM paid
)
INSERT INTO "SubscriptionPeriod" ("id", "subscriptionId", "paymentId", "monthlyPrice", "startsAt", "endsAt")
SELECT gen_random_uuid(), s."subscriptionId", s."id",
  CASE
    WHEN s."source" = 'GIFT' THEN NULL
    WHEN s."billingPeriod" = 'YEAR' THEN COALESCE(
      (SELECT price."amount" FROM "BillingPlanPrice" price
       WHERE price."planId" = s."planId" AND price."countryCode" = s."countryCode" AND price."currency" = s."currency"
         AND price."billingPeriod" = 'MONTH' AND price."effectiveFrom" <= COALESCE(s."paidAt", s."createdAt")
       ORDER BY price."effectiveFrom" DESC LIMIT 1),
      ROUND(s."amount" / 12, 2))
    ELSE s."amount"
  END,
  s."periodStart", s."spanEnd"
FROM spans s
WHERE s."spanEnd" > s."periodStart";

UPDATE "AiAddonPeriod" month
SET "monthlyPrice" = CASE
  WHEN p."billingPeriod" = 'YEAR' THEN COALESCE(
    (SELECT price."amount" FROM "AiPackPrice" price
     WHERE price."dialogs" = p."addonDialogs" AND price."countryCode" = p."countryCode"
       AND price."currency" = p."currency" AND price."billingPeriod" = 'MONTH'),
    ROUND(p."amount" / 12, 2))
  ELSE p."amount"
END
FROM "SubscriptionPayment" p
WHERE p."id" = month."paymentId" AND p."addonKind" = 'PERIOD' AND p."source" <> 'GIFT';
