import { Prisma } from '@prisma/client';
import { localDaySql } from '../../../shared/database/fragments/local-day.sql.js';
import { ReceivedScope } from '../interfaces/received-scope.interface.js';

/** `RECEIVED_PAYMENT_WHERE` for raw queries over `"SubscriptionPayment" p`. */
export const MONEY_SQL = Prisma.sql`(p."status" = 'PAID' AND p."provider" <> 'COMPLIMENTARY')`;

/** The one condition of the received money: its totals and the list behind them. */
export function receivedSql({
  from,
  to,
  knownAt,
  exceptBrandIds,
}: ReceivedScope): Prisma.Sql {
  return Prisma.sql`${MONEY_SQL} AND p."paidAt" >= ${from} AND p."paidAt" < ${to}
    AND coalesce(p."confirmedAt", p."paidAt") <= ${knownAt}
    AND NOT (p."brandId" = ANY(${exceptBrandIds}::text[]))`;
}

/** `yyyy-MM` of the payment. */
export function receivedMonthSql({
  timezone,
}: Pick<ReceivedScope, 'timezone'>): Prisma.Sql {
  return Prisma.sql`left(${localDaySql(Prisma.sql`p."paidAt"`, Prisma.sql`${timezone}`)}, 7)`;
}
