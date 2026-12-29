import { Prisma } from '@prisma/client';
import { localDaySql } from '../../../shared/database/fragments/local-day.sql.js';
import { ReceivedScope } from '../interfaces/received-scope.interface.js';

/** `RECEIVED_PAYMENT_WHERE` for raw queries over `"SubscriptionPayment"`. */
export const moneySql = (payment: Prisma.Sql = Prisma.sql`p`): Prisma.Sql =>
  Prisma.sql`(${payment}."status" = 'PAID' AND ${payment}."source" <> 'GIFT')`;

/** Not all of the money of the payment has gone back: `PaymentMoneyCalculator.returned` for raw queries. */
export const keptMoneySql = (payment: Prisma.Sql = Prisma.sql`p`): Prisma.Sql =>
  Prisma.sql`(${moneySql(payment)} AND ${payment}."amount" > (
    SELECT coalesce(sum(back."amount"), 0) FROM (
      SELECT r."amount" FROM "PaymentRefund" r
      WHERE r."paymentId" = ${payment}."id" AND r."state" = 'SUCCEEDED' AND r."reason" <> 'NOT_APPLIED'
      UNION ALL
      SELECT t."amount" FROM "ProviderTransaction" t
      JOIN "ProviderTransaction" paid ON paid."providerCode" = t."providerCode"
        AND paid."providerAccount" = t."providerAccount" AND paid."uid" = t."parentUid" AND paid."decision" = 'APPLIED'
      WHERE t."paymentId" = ${payment}."id" AND t."kind" IN ('REFUND', 'CHARGEBACK')
        AND NOT EXISTS (SELECT 1 FROM "PaymentRefund" own WHERE own."refundTransactionId" = t."id")
    ) back))`;

/** The one condition of the received payments: their totals and the list behind them. */
export function receivedSql({
  from,
  to,
  knownAt,
  exceptBrandIds,
}: Omit<ReceivedScope, 'timezone'>): Prisma.Sql {
  return Prisma.sql`${moneySql()} AND p."paidAt" >= ${from} AND p."paidAt" < ${to}
    AND coalesce(p."confirmedAt", p."paidAt") <= ${knownAt}
    AND NOT (p."brandId" = ANY(${exceptBrandIds}::text[]))`;
}

/**
 * «Получено»: the payments and, with a minus on the day it went, the money that went back. Money that bought nothing is in
 * neither. A refund with a movement of the provider is counted by the movement.
 */
export function movedMoneySql(
  scope: Omit<ReceivedScope, 'timezone'>,
): Prisma.Sql {
  const { from, to, knownAt, exceptBrandIds } = scope;
  return Prisma.sql`
    SELECT p."currency", p."purpose", p."amount", p."paidAt" AS "at", 1 AS "payments"
    FROM "SubscriptionPayment" p WHERE ${receivedSql(scope)}
    UNION ALL
    SELECT t."currency", p."purpose", -t."amount", t."occurredAt", 0
    FROM "ProviderTransaction" t
    JOIN "ProviderTransaction" paid ON paid."providerCode" = t."providerCode"
      AND paid."providerAccount" = t."providerAccount" AND paid."uid" = t."parentUid" AND paid."decision" = 'APPLIED'
    JOIN "SubscriptionPayment" p ON p."id" = t."paymentId"
    WHERE t."kind" IN ('REFUND', 'CHARGEBACK') AND t."occurredAt" >= ${from} AND t."occurredAt" < ${to}
      AND t."createdAt" <= ${knownAt} AND NOT (p."brandId" = ANY(${exceptBrandIds}::text[]))
    UNION ALL
    SELECT r."currency", p."purpose", -r."amount", r."finishedAt", 0
    FROM "PaymentRefund" r
    JOIN "SubscriptionPayment" p ON p."id" = r."paymentId"
    WHERE r."state" = 'SUCCEEDED' AND r."refundTransactionId" IS NULL AND r."reason" <> 'NOT_APPLIED'
      AND r."finishedAt" >= ${from} AND r."finishedAt" < ${to}
      AND r."createdAt" <= ${knownAt} AND NOT (p."brandId" = ANY(${exceptBrandIds}::text[]))`;
}

/** `yyyy-MM` of a UTC moment. */
export function monthSql(
  at: Prisma.Sql,
  { timezone }: Pick<ReceivedScope, 'timezone'>,
): Prisma.Sql {
  return Prisma.sql`left(${localDaySql(at, Prisma.sql`${timezone}`)}, 7)`;
}
