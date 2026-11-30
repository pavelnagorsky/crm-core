import { Prisma } from '@prisma/client';
import { ClientHistoryOrderBy } from '../enums/client-history-order-by.enum.js';
import { OrderDirection } from '../enums/order-direction.enum.js';
import { ClientHistorySqlTotal } from '../interfaces/client-history-sql-total.interface.js';
import { ClientHistorySummary } from '../interfaces/client-history-summary.interface.js';
import { MoneyUtils } from '../money/money.utils.js';

/**
 * Joins the location of a row as `l` and its brand as `br`, keeping only active locations of
 * the brand. A row of a deleted location, or of a location of another brand, drops out.
 */
export function brandLocationJoinSql(
  locationId: Prisma.Sql,
  brandId: string,
): Prisma.Sql {
  return Prisma.sql`JOIN "Location" l ON l."id" = ${locationId}
      AND l."brandId" = ${brandId} AND l."deletedAt" IS NULL
    JOIN "Brand" br ON br."id" = l."brandId" AND br."deletedAt" IS NULL`;
}

/** `AND` conditions of the optional location and half-open date bounds; empty without them. */
export function historyFilterSql(
  query: { locationId?: string; from?: Date; to?: Date },
  columns: { locationId: Prisma.Sql; date: Prisma.Sql },
): Prisma.Sql {
  return Prisma.sql`
    ${query.locationId ? Prisma.sql`AND ${columns.locationId} = ${query.locationId}` : Prisma.empty}
    ${query.from ? Prisma.sql`AND ${columns.date} >= ${query.from}` : Prisma.empty}
    ${query.to ? Prisma.sql`AND ${columns.date} < ${query.to}` : Prisma.empty}`;
}

/** `ORDER BY` of a list: the chosen key, then the date, then the id, so pages never overlap. */
export function historyOrderSql(
  query: { orderBy: ClientHistoryOrderBy; direction: OrderDirection },
  columns: { amount: Prisma.Sql; date: Prisma.Sql; id: Prisma.Sql },
): Prisma.Sql {
  const direction =
    query.direction === OrderDirection.ASC
      ? Prisma.raw('ASC')
      : Prisma.raw('DESC');
  return query.orderBy === ClientHistoryOrderBy.AMOUNT
    ? Prisma.sql`ORDER BY ${columns.amount} ${direction}, ${columns.date} ${direction}, ${columns.id} ${direction}`
    : Prisma.sql`ORDER BY ${columns.date} ${direction}, ${columns.id} ${direction}`;
}

export function historyLimitSql(query: {
  page: number;
  pageSize: number;
}): Prisma.Sql {
  return Prisma.sql`LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
}

/** Rows of a history list and its totals by currency from the groups the database returned. */
export function clientHistorySummary(
  rows: readonly ClientHistorySqlTotal[],
): ClientHistorySummary {
  const totals = rows
    .filter((row) => row.counted)
    .map((row) => ({
      currency: row.currency,
      count: Number(row.count),
      amount: MoneyUtils.decimal(row.amount),
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
  return {
    totalItems: rows.reduce((sum, row) => sum + Number(row.count), 0),
    totals,
  };
}

/**
 * Columns of a page query that reads `FROM <rows> r`. They are qualified with `r`: the select
 * list casts amounts to text under the same names, and a bare `ORDER BY "amount"` would sort
 * by that text.
 */
export function historyRowColumns(dateColumn: 'occurredAt' | 'startAt'): {
  amount: Prisma.Sql;
  date: Prisma.Sql;
  id: Prisma.Sql;
} {
  return {
    amount: Prisma.sql`r."amount"`,
    date: Prisma.sql`r.${Prisma.raw(`"${dateColumn}"`)}`,
    id: Prisma.sql`r."id"`,
  };
}
