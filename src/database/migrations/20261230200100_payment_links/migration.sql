-- Links an administrator sends: whoever has one pays without a sign-in.
CREATE TABLE "PaymentLink" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "brandId" TEXT NOT NULL,
  "purpose" "SubscriptionPaymentPurpose" NOT NULL,
  "planId" TEXT,
  "planName" VARCHAR(100),
  "billingPeriod" "BillingPeriod",
  "addonKind" "AiAddonPaymentKind",
  "addonDialogs" INTEGER,
  "title" VARCHAR(200),
  "countryCode" VARCHAR(2) NOT NULL,
  "currency" VARCHAR(3) NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokeReason" VARCHAR(32),
  CONSTRAINT "PaymentLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PaymentLink_amount_ck" CHECK ("amount" > 0),
  CONSTRAINT "PaymentLink_revoked_ck" CHECK (("revokedAt" IS NULL) = ("revokeReason" IS NULL)),
  CONSTRAINT "PaymentLink_purpose_ck" CHECK (
    CASE "purpose"
      WHEN 'PLAN' THEN "planId" IS NOT NULL AND "planName" IS NOT NULL AND "billingPeriod" IS NOT NULL
      WHEN 'AI_CLIENT_BOOKING' THEN "addonDialogs" IS NOT NULL AND "addonKind" IS NOT NULL
      ELSE "title" IS NOT NULL
    END
  )
);
CREATE UNIQUE INDEX "PaymentLink_tokenHash_key" ON "PaymentLink"("tokenHash");
CREATE INDEX "PaymentLink_brandId_createdAt_id_idx" ON "PaymentLink"("brandId", "createdAt", "id");
CREATE INDEX "PaymentLink_createdAt_id_idx" ON "PaymentLink"("createdAt", "id");
ALTER TABLE "PaymentLink" ADD CONSTRAINT "PaymentLink_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SubscriptionPayment" ADD COLUMN "linkId" TEXT;
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_linkId_fkey"
  FOREIGN KEY ("linkId") REFERENCES "PaymentLink"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_link_ck"
  CHECK ("linkId" IS NULL OR "source" = 'ONLINE');
CREATE INDEX "SubscriptionPayment_linkId_idx" ON "SubscriptionPayment"("linkId");
CREATE UNIQUE INDEX "SubscriptionPayment_link_pending" ON "SubscriptionPayment"("linkId") WHERE "status" = 'PENDING';
