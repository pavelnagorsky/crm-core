-- Where a payment comes from (docs/online-payments-tech-plan.md, section 3) instead of the list of providers.

-- Nothing has ever been written here; if something was, stop instead of losing it.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SubscriptionPayment" WHERE "externalId" IS NOT NULL OR "providerData" IS NOT NULL) THEN
    RAISE EXCEPTION 'SubscriptionPayment has externalId or providerData: move them by hand first';
  END IF;
END $$;

CREATE TYPE "PaymentSource" AS ENUM ('ONLINE', 'MANUAL', 'GIFT');

ALTER TABLE "SubscriptionPayment"
  ADD COLUMN "source" "PaymentSource",
  ADD COLUMN "providerCode" VARCHAR(32),
  ADD COLUMN "providerAccount" VARCHAR(64),
  ADD COLUMN "title" VARCHAR(200);

UPDATE "SubscriptionPayment"
SET "source" = CASE "provider" WHEN 'COMPLIMENTARY' THEN 'GIFT' ELSE 'MANUAL' END::"PaymentSource";

ALTER TABLE "SubscriptionPayment" ALTER COLUMN "source" SET NOT NULL;

-- The history of a subscription names the source too.
UPDATE "SubscriptionEvent"
SET "payload" = ("payload" - 'provider')
  || jsonb_build_object('source', CASE "payload" ->> 'provider' WHEN 'COMPLIMENTARY' THEN 'GIFT' ELSE 'MANUAL' END)
WHERE "payload" ? 'provider';

ALTER TABLE "SubscriptionPayment" DROP CONSTRAINT "SubscriptionPayment_complimentary_check";
DROP INDEX "SubscriptionPayment_provider_externalId_key";
ALTER TABLE "SubscriptionPayment"
  DROP COLUMN "provider",
  DROP COLUMN "externalId",
  DROP COLUMN "providerData";
DROP TYPE "SubscriptionPaymentProvider";

ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_gift_ck" CHECK (("source" = 'GIFT') = ("amount" = 0));
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_provider_ck" CHECK (
  ("source" = 'ONLINE') = ("providerCode" IS NOT NULL) AND ("source" = 'ONLINE') = ("providerAccount" IS NOT NULL)
);

-- A service of ours has a title and no term.
ALTER TABLE "SubscriptionPayment" DROP CONSTRAINT "SubscriptionPayment_plan_ck";
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_purpose_ck" CHECK (
  CASE "purpose"
    WHEN 'PLAN' THEN "planId" IS NOT NULL AND "planName" IS NOT NULL AND "billingPeriod" IS NOT NULL
    WHEN 'AI_CLIENT_BOOKING' THEN "addonDialogs" IS NOT NULL AND "addonKind" IS NOT NULL
    ELSE "title" IS NOT NULL AND "periodStart" IS NULL AND "periodEnd" IS NULL
  END
);
ALTER TABLE "SubscriptionPayment" DROP CONSTRAINT "SubscriptionPayment_paid_check";
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_paid_ck" CHECK (
  ("status" = 'PAID') = ("paidAt" IS NOT NULL)
  AND ("status" <> 'PAID' OR "purpose" = 'OTHER' OR ("periodStart" IS NOT NULL AND "periodEnd" IS NOT NULL))
  AND ("status" = 'PAID' OR ("periodStart" IS NULL AND "periodEnd" IS NULL))
);

-- Services may be sold side by side.
DROP INDEX "SubscriptionPayment_one_pending";
CREATE UNIQUE INDEX "SubscriptionPayment_one_pending" ON "SubscriptionPayment" ("subscriptionId", "purpose")
  WHERE "status" = 'PENDING' AND "purpose" <> 'OTHER';

-- Money outlives the brand: its rows are kept for ten years.
ALTER TABLE "SubscriptionPayment" DROP CONSTRAINT "SubscriptionPayment_subscriptionId_fkey";
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AiAddonPeriod" DROP CONSTRAINT "AiAddonPeriod_paymentId_fkey";
ALTER TABLE "AiAddonPeriod" ADD CONSTRAINT "AiAddonPeriod_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "SubscriptionPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
