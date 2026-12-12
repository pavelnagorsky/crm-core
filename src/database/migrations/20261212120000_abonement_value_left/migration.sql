-- The money left on an abonement is kept on its details instead of summing the journal on every read.
BEGIN;

ALTER TABLE "AbonementDetails" ADD COLUMN "valueLeft" DECIMAL(10,2) NOT NULL DEFAULT 0;

UPDATE "AbonementDetails" d
SET "valueLeft" = s.total
FROM (
  SELECT "accountId", COALESCE(SUM("value"), 0) AS total
  FROM "LoyaltyEntry"
  GROUP BY "accountId"
) s
WHERE s."accountId" = d."accountId";

ALTER TABLE "AbonementDetails" ALTER COLUMN "valueLeft" DROP DEFAULT;

COMMIT;
