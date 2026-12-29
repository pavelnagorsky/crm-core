import { PaymentDocumentKind, Prisma } from '@prisma/client';
import { moneySql } from '../../rules/received-payments.sql.js';

interface Undocumented {
  now: Date;
  /** Payments touched later are left to the people who open them. */
  settledAt: Date;
  /** Older receipts nobody could copy are given up. */
  receiptsSince: Date;
  after: string;
  take: number;
}

/** Payments that lack a document they have a right to: `PaymentDocumentsCalculator.list` for raw queries, not narrower. */
export const undocumentedPaymentsSql = ({
  now,
  settledAt,
  receiptsSince,
  after,
  take,
}: Undocumented): Prisma.Sql => Prisma.sql`
  SELECT p."id" FROM "SubscriptionPayment" p
  WHERE p."id" > ${after} AND p."updatedAt" < ${settledAt} AND (
    (${moneySql()} AND ${lacks(PaymentDocumentKind.CONFIRMATION, Prisma.sql`p."id"`)})
    OR (${moneySql()} AND p."purpose" <> 'OTHER' AND ${lacks(PaymentDocumentKind.ACT, Prisma.sql`p."id"`)}
      AND CASE
        WHEN EXISTS (SELECT 1 FROM "SubscriptionPeriod" s WHERE s."paymentId" = p."id")
          OR EXISTS (SELECT 1 FROM "AiAddonPeriod" a WHERE a."paymentId" = p."id")
        THEN NOT EXISTS (SELECT 1 FROM "SubscriptionPeriod" s WHERE s."paymentId" = p."id" AND s."endsAt" > ${now})
          AND NOT EXISTS (SELECT 1 FROM "AiAddonPeriod" a WHERE a."paymentId" = p."id" AND a."endsAt" > ${now})
        ELSE p."periodEnd" <= ${now}
      END
      AND p."amount" > (
        SELECT coalesce(sum(r."amount"), 0) FROM "PaymentRefund" r
        WHERE r."paymentId" = p."id" AND r."state" = 'SUCCEEDED' AND r."reason" <> 'NOT_APPLIED'))
    OR EXISTS (SELECT 1 FROM "PaymentRefund" r
      WHERE r."paymentId" = p."id" AND r."state" = 'SUCCEEDED' AND ${lacks(PaymentDocumentKind.REFUND, Prisma.sql`r."id"`)})
    OR EXISTS (SELECT 1 FROM "ProviderTransaction" t
      WHERE t."paymentId" = p."id" AND t."receiptUrl" IS NOT NULL AND t."occurredAt" >= ${receiptsSince}
        AND ${lacks(PaymentDocumentKind.RECEIPT, Prisma.sql`t."id"`)})
  )
  ORDER BY p."id" LIMIT ${take}`;

const lacks = (kind: PaymentDocumentKind, subjectId: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`NOT EXISTS (SELECT 1 FROM "PaymentDocument" d
    WHERE d."kind" = ${kind}::"PaymentDocumentKind" AND d."subjectId" = ${subjectId})`;
