-- Sale columns of LoyaltyAccount are nullable: a bonus account (stage 2) has no sale, no name and
-- no zone of a sale location (docs/refactoring-plan.md, D14, M6). A certificate and an abonement
-- still need all of them (CHECK).

-- Fail with a clear message instead of a bare CHECK violation when old rows break the rule.
DO $$
DECLARE
  broken INTEGER;
BEGIN
  SELECT count(*) INTO broken
  FROM "LoyaltyAccount"
  WHERE "type" IN ('CERTIFICATE', 'ABONEMENT')
    AND (
      "name" IS NULL OR "initialAmount" IS NULL OR "timezone" IS NULL OR "soldLocationId" IS NULL
      OR "orderId" IS NULL OR "orderItemId" IS NULL OR "issuedAt" IS NULL
    );
  IF broken > 0 THEN
    RAISE EXCEPTION 'LoyaltyAccount: % certificate or abonement rows lack sale columns', broken;
  END IF;
END $$;

ALTER TABLE "LoyaltyAccount"
  ALTER COLUMN "name" DROP NOT NULL,
  ALTER COLUMN "initialAmount" DROP NOT NULL,
  ALTER COLUMN "timezone" DROP NOT NULL,
  ALTER COLUMN "soldLocationId" DROP NOT NULL,
  ALTER COLUMN "orderId" DROP NOT NULL,
  ALTER COLUMN "orderItemId" DROP NOT NULL,
  ALTER COLUMN "issuedAt" DROP NOT NULL;

ALTER TABLE "LoyaltyAccount" ADD CONSTRAINT "LoyaltyAccount_sale_check"
  CHECK (
    "type" NOT IN ('CERTIFICATE', 'ABONEMENT')
    OR (
      "name" IS NOT NULL AND "initialAmount" IS NOT NULL AND "timezone" IS NOT NULL
      AND "soldLocationId" IS NOT NULL AND "orderId" IS NOT NULL AND "orderItemId" IS NOT NULL
      AND "issuedAt" IS NOT NULL
    )
  );
