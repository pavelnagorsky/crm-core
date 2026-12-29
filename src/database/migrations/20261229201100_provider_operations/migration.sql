-- What we asked a provider for and the money it moved (docs/online-payments-tech-plan.md, section 4).

CREATE TYPE "ProviderOperationKind" AS ENUM ('PAGE', 'CHARGE', 'REFUND');

CREATE TYPE "ProviderOperationState" AS ENUM ('CREATED', 'OPEN', 'SUCCEEDED', 'DECLINED', 'EXPIRED', 'NOT_STARTED');

CREATE TYPE "ProviderTransactionKind" AS ENUM ('PAYMENT', 'REFUND', 'CHARGEBACK');

CREATE TYPE "TransactionDecision" AS ENUM ('PENDING', 'APPLIED', 'NOT_APPLIED', 'RECORDED');

CREATE TYPE "NotAppliedReason" AS ENUM ('SUPERSEDED', 'SECOND_PAYMENT', 'TERMS_CHANGED', 'MISMATCH', 'AI_OUTDATED', 'AI_OFF', 'BRAND_DELETED', 'TEST_MODE', 'RULE');

CREATE TABLE "ProviderOperation" (
    "id" TEXT NOT NULL,
    "kind" "ProviderOperationKind" NOT NULL,
    "state" "ProviderOperationState" NOT NULL DEFAULT 'CREATED',
    "paymentId" TEXT NOT NULL,
    "providerCode" VARCHAR(32) NOT NULL,
    "providerAccount" VARCHAR(64) NOT NULL,
    "externalRef" VARCHAR(255),
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "isTest" BOOLEAN NOT NULL,
    "pageAction" JSONB,
    "authorizedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "nextCheckAt" TIMESTAMP(3),
    "declineCode" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderOperation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProviderTransaction" (
    "id" TEXT NOT NULL,
    "providerCode" VARCHAR(32) NOT NULL,
    "providerAccount" VARCHAR(64) NOT NULL,
    "uid" VARCHAR(128) NOT NULL,
    "kind" "ProviderTransactionKind" NOT NULL,
    "operationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "parentUid" VARCHAR(128),
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "isTest" BOOLEAN NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "cardBrand" VARCHAR(32),
    "cardLast4" VARCHAR(4),
    "receiptUrl" VARCHAR(2048),
    "decision" "TransactionDecision" NOT NULL,
    "reason" "NotAppliedReason",
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProviderOperation_paymentId_createdAt_idx" ON "ProviderOperation"("paymentId", "createdAt");

CREATE INDEX "ProviderOperation_nextCheckAt_idx" ON "ProviderOperation"("nextCheckAt");

CREATE UNIQUE INDEX "ProviderOperation_providerCode_providerAccount_externalRef_key" ON "ProviderOperation"("providerCode", "providerAccount", "externalRef");

CREATE INDEX "ProviderTransaction_paymentId_idx" ON "ProviderTransaction"("paymentId");

CREATE INDEX "ProviderTransaction_operationId_idx" ON "ProviderTransaction"("operationId");

CREATE UNIQUE INDEX "ProviderTransaction_providerCode_providerAccount_uid_key" ON "ProviderTransaction"("providerCode", "providerAccount", "uid");

ALTER TABLE "ProviderOperation" ADD CONSTRAINT "ProviderOperation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProviderTransaction" ADD CONSTRAINT "ProviderTransaction_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProviderOperation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProviderTransaction" ADD CONSTRAINT "ProviderTransaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProviderOperation" ADD CONSTRAINT "ProviderOperation_amount_ck" CHECK ("amount" > 0);
ALTER TABLE "ProviderOperation" ADD CONSTRAINT "ProviderOperation_page_ck" CHECK (
  "kind" <> 'PAGE' OR "state" IN ('CREATED', 'NOT_STARTED') OR ("externalRef" IS NOT NULL AND "pageAction" IS NOT NULL)
);
-- Two of them at once could take the money twice.
CREATE UNIQUE INDEX "ProviderOperation_one_open" ON "ProviderOperation" ("paymentId")
  WHERE "state" IN ('CREATED', 'OPEN') AND "kind" <> 'REFUND';

ALTER TABLE "ProviderTransaction" ADD CONSTRAINT "ProviderTransaction_decision_ck" CHECK (
  ("decision" = 'RECORDED') = ("kind" <> 'PAYMENT')
  AND ("decision" = 'NOT_APPLIED') = ("reason" IS NOT NULL)
  AND ("decision" IN ('APPLIED', 'NOT_APPLIED')) = ("decidedAt" IS NOT NULL)
);
-- The same payment is never credited twice.
CREATE UNIQUE INDEX "ProviderTransaction_one_applied" ON "ProviderTransaction" ("paymentId") WHERE "decision" = 'APPLIED';
