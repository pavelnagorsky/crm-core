-- Auto-renewal: a card kept by a provider, what an owner has agreed to and each charge.
CREATE TYPE "RenewalStopReason" AS ENUM
  ('OWNER', 'ADMIN', 'OWNER_CHANGED', 'BRAND_DELETED', 'REFUND', 'DISPUTE', 'OTHER_PURCHASE', 'REPLACED', 'NO_CARD');
CREATE TYPE "RenewalProblem" AS ENUM
  ('CLOSED', 'AI_OFF', 'NOT_SOLD', 'OVER_LIMIT', 'TERMS_CHANGED', 'PROVIDER', 'CHARGE_FAILED');

CREATE TABLE "SavedCard" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "providerCode" VARCHAR(32) NOT NULL,
  "providerAccount" VARCHAR(64) NOT NULL,
  "token" TEXT,
  "brand" VARCHAR(32),
  "last4" VARCHAR(4),
  "expiresMonth" SMALLINT,
  "expiresYear" SMALLINT,
  "isTest" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokeReason" "RenewalStopReason",
  CONSTRAINT "SavedCard_pkey" PRIMARY KEY ("id"),
  -- A card that is not used any more leaves no way to charge it.
  CONSTRAINT "SavedCard_revoked_ck" CHECK (
    ("revokedAt" IS NULL) = ("token" IS NOT NULL) AND ("revokedAt" IS NULL) = ("revokeReason" IS NULL)
  )
);
CREATE INDEX "SavedCard_subscriptionId_idx" ON "SavedCard"("subscriptionId");
CREATE UNIQUE INDEX "SavedCard_one_active" ON "SavedCard"("subscriptionId") WHERE "revokedAt" IS NULL;
ALTER TABLE "SavedCard" ADD CONSTRAINT "SavedCard_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RenewalConsent" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "purpose" "SubscriptionPaymentPurpose" NOT NULL,
  "userId" TEXT NOT NULL,
  "ip" VARCHAR(64) NOT NULL,
  "consentVersion" VARCHAR(32) NOT NULL,
  "paymentId" TEXT,
  "planId" TEXT,
  "addonDialogs" INTEGER,
  "billingPeriod" "BillingPeriod" NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "activatedAt" TIMESTAMP(3),
  "disabledAt" TIMESTAMP(3),
  "disableReason" "RenewalStopReason",
  "problem" "RenewalProblem",
  "nextChargeAt" TIMESTAMP(3),
  "announcedFor" TIMESTAMP(3),
  "announcedAmount" DECIMAL(10,2),
  "announcedAt" TIMESTAMP(3),
  "announcedChargeAt" TIMESTAMP(3),
  "newAmount" DECIMAL(10,2),
  "newAmountNoticedAt" TIMESTAMP(3),
  CONSTRAINT "RenewalConsent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RenewalConsent_amount_ck" CHECK ("amount" > 0 AND ("newAmount" IS NULL OR "newAmount" > "amount")),
  CONSTRAINT "RenewalConsent_disabled_ck" CHECK (("disabledAt" IS NULL) = ("disableReason" IS NULL)),
  CONSTRAINT "RenewalConsent_announced_ck" CHECK (
    num_nonnulls("announcedFor", "announcedAmount", "announcedAt", "announcedChargeAt") IN (0, 4)
  ),
  CONSTRAINT "RenewalConsent_new_amount_ck" CHECK (("newAmount" IS NULL) = ("newAmountNoticedAt" IS NULL)),
  CONSTRAINT "RenewalConsent_purpose_ck" CHECK (
    CASE "purpose"
      WHEN 'PLAN' THEN "planId" IS NOT NULL AND "addonDialogs" IS NULL
      WHEN 'AI_CLIENT_BOOKING' THEN "addonDialogs" IS NOT NULL AND "planId" IS NULL
      ELSE FALSE
    END
  )
);
CREATE UNIQUE INDEX "RenewalConsent_paymentId_key" ON "RenewalConsent"("paymentId");
CREATE INDEX "RenewalConsent_subscriptionId_purpose_idx" ON "RenewalConsent"("subscriptionId", "purpose");
CREATE UNIQUE INDEX "RenewalConsent_one_active" ON "RenewalConsent"("subscriptionId", "purpose")
  WHERE "activatedAt" IS NOT NULL AND "disabledAt" IS NULL;
ALTER TABLE "RenewalConsent" ADD CONSTRAINT "RenewalConsent_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RenewalConsent" ADD CONSTRAINT "RenewalConsent_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "RenewalAttempt" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "consentId" TEXT NOT NULL,
  "cardId" TEXT NOT NULL,
  "purpose" "SubscriptionPaymentPurpose" NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "number" SMALLINT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "retryAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RenewalAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RenewalAttempt_paymentId_key" ON "RenewalAttempt"("paymentId");
CREATE UNIQUE INDEX "RenewalAttempt_subscriptionId_purpose_periodEnd_number_key"
  ON "RenewalAttempt"("subscriptionId", "purpose", "periodEnd", "number");
CREATE INDEX "RenewalAttempt_consentId_idx" ON "RenewalAttempt"("consentId");
CREATE INDEX "RenewalAttempt_cardId_idx" ON "RenewalAttempt"("cardId");
ALTER TABLE "RenewalAttempt" ADD CONSTRAINT "RenewalAttempt_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RenewalAttempt" ADD CONSTRAINT "RenewalAttempt_consentId_fkey"
  FOREIGN KEY ("consentId") REFERENCES "RenewalConsent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RenewalAttempt" ADD CONSTRAINT "RenewalAttempt_cardId_fkey"
  FOREIGN KEY ("cardId") REFERENCES "SavedCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RenewalAttempt" ADD CONSTRAINT "RenewalAttempt_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
