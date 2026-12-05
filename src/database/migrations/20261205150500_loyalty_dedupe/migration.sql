-- Loyalty dedupe in columns instead of JSON of DomainEvent and message logs
-- (docs/refactoring-plan.md, D8, M3; B19, F7).

-- A manual abonement write-off keeps the key of its request: a retry with it writes nothing.
ALTER TABLE "LoyaltyEntry" ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "LoyaltyEntry_accountId_idempotencyKey_key" ON "LoyaltyEntry"("accountId", "idempotencyKey");

-- The last day the client was already told about: the expiring notice goes once per last day.
ALTER TABLE "LoyaltyAccount" ADD COLUMN "expiringNoticeFor" DATE;

-- Accounts already told keep their mark: an expiring SMS or email logged for the account, or an
-- abonement reminder event for its current last day.
UPDATE "LoyaltyAccount" a
SET "expiringNoticeFor" = a."validUntil"
WHERE a."validUntil" IS NOT NULL
  AND (
    EXISTS (
      SELECT 1 FROM "SmsMessage" s
      WHERE s."accountId" = a."id"
        AND s."kind" IN ('CERTIFICATE_EXPIRING', 'ABONEMENT_EXPIRING')
    )
    OR EXISTS (
      SELECT 1 FROM "EmailMessage" e
      WHERE e."template" IN ('certificate-expiring', 'abonement-expiring')
        AND e."payload"->>'accountId' = a."id"
    )
    OR EXISTS (
      SELECT 1 FROM "DomainEvent" d
      WHERE d."type" = 'loyalty.abonement-expiring'
        AND d."subjectType" = 'LOYALTY_ACCOUNT'
        AND d."subjectId" = a."id"
        AND d."data"->>'validUntil' = to_char(a."validUntil", 'YYYY-MM-DD')
    )
  );
