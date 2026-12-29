import { PaymentDocumentKind, Prisma } from '@prisma/client';
import { keptMoneySql, moneySql } from '../../rules/received-payments.sql.js';
import { Undocumented } from '../interfaces/undocumented.interface.js';

/** Test money `t` that has bought nothing. */
const trialSql = Prisma.sql`(t."isTest" AND NOT EXISTS (SELECT 1 FROM "ProviderTransaction" a
  WHERE a."paymentId" = t."paymentId" AND a."isTest" AND a."decision" = 'APPLIED'))`;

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
    OR (${keptMoneySql()} AND p."purpose" <> 'OTHER' AND ${lacks(PaymentDocumentKind.ACT, Prisma.sql`p."id"`)}
      AND CASE
        WHEN EXISTS (SELECT 1 FROM "SubscriptionPeriod" s WHERE s."paymentId" = p."id")
          OR EXISTS (SELECT 1 FROM "AiAddonPeriod" a WHERE a."paymentId" = p."id")
        THEN NOT EXISTS (SELECT 1 FROM "SubscriptionPeriod" s WHERE s."paymentId" = p."id" AND s."endsAt" > ${now})
          AND NOT EXISTS (SELECT 1 FROM "AiAddonPeriod" a WHERE a."paymentId" = p."id" AND a."endsAt" > ${now})
        ELSE p."periodEnd" <= ${now} AND NOT EXISTS (SELECT 1 FROM "PaymentRefund" r
          WHERE r."paymentId" = p."id" AND r."state" = 'SUCCEEDED' AND r."access" <> 'KEEP')
      END)
    OR EXISTS (SELECT 1 FROM "PaymentRefund" r
      WHERE r."paymentId" = p."id" AND r."state" = 'SUCCEEDED' AND ${lacks(PaymentDocumentKind.REFUND, Prisma.sql`r."id"`)}
        AND NOT EXISTS (SELECT 1 FROM "ProviderTransaction" t WHERE t."id" = r."transactionId" AND ${trialSql}))
    OR EXISTS (SELECT 1 FROM "ProviderTransaction" t
      WHERE t."paymentId" = p."id" AND t."receiptUrl" IS NOT NULL AND t."occurredAt" >= ${receiptsSince}
        AND ${lacks(PaymentDocumentKind.RECEIPT, Prisma.sql`t."id"`)} AND NOT ${trialSql})
  )
  ORDER BY p."id" LIMIT ${take}`;

const lacks = (kind: PaymentDocumentKind, subjectId: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`NOT EXISTS (SELECT 1 FROM "PaymentDocument" d
    WHERE d."kind" = ${kind}::"PaymentDocumentKind" AND d."subjectId" = ${subjectId})`;
