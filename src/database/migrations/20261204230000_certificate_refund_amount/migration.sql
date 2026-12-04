-- VOID: money given back to the buyer of a certificate voided by hand, with payment tracking on or off.
ALTER TABLE "LoyaltyEntry" ADD COLUMN "refundAmount" DECIMAL(12,2);

-- Backfill. Until now that money was read from the active CASH and CARD refunds, not of a product
-- return, of the sale order of a certificate voided by hand (the revenue rule). Each such refund
-- goes to the VOID line of that order created closest to it, so it counts once. The line takes
-- the refund date, not before the previous line of its account.
WITH refunds AS (
  SELECT op."id", op."orderId", op."createdAt",
         SUM(p."amount") AS "amount",
         MAX(p."occurredAt") AS "occurredAt"
  FROM "PaymentOperation" op
  JOIN "Payment" p ON p."operationId" = op."id"
  JOIN "Order" sale ON sale."id" = op."orderId"
  WHERE op."orderReturnId" IS NULL
    AND p."type"::text = 'REFUND'
    AND p."method"::text IN ('CASH', 'CARD')
    AND p."voidedAt" IS NULL
    AND sale."status"::text = 'ACTIVE'
  GROUP BY op."id", op."orderId", op."createdAt"
),
matched AS (
  SELECT DISTINCT ON (r."id") r."id", e."id" AS "entryId", r."amount", r."occurredAt"
  FROM refunds r
  JOIN "LoyaltyAccount" a ON a."orderId" = r."orderId"
    AND a."type"::text = 'CERTIFICATE'
    AND a."status"::text = 'VOIDED'
  JOIN "LoyaltyEntry" e ON e."accountId" = a."id" AND e."kind"::text = 'VOID'
  ORDER BY r."id", ABS(EXTRACT(EPOCH FROM (e."createdAt" - r."createdAt")))
),
totals AS (
  SELECT "entryId", SUM("amount") AS "amount", MAX("occurredAt") AS "occurredAt"
  FROM matched
  GROUP BY "entryId"
)
UPDATE "LoyaltyEntry" e
SET "refundAmount" = t."amount",
    "occurredAt" = GREATEST(
      t."occurredAt",
      COALESCE(
        (SELECT MAX(prior."occurredAt")
         FROM "LoyaltyEntry" prior
         WHERE prior."accountId" = e."accountId"
           AND prior."createdAt" < e."createdAt"),
        t."occurredAt"
      )
    )
FROM totals t
WHERE e."id" = t."entryId";
