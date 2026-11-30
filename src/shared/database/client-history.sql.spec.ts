import { Prisma } from '@prisma/client';
import { ClientHistoryOrderBy } from '../enums/client-history-order-by.enum.js';
import { OrderDirection } from '../enums/order-direction.enum.js';
import {
  clientHistorySummary,
  historyFilterSql,
  historyLimitSql,
  historyOrderSql,
} from './client-history.sql.js';

const columns = {
  amount: Prisma.sql`"amount"`,
  date: Prisma.sql`"date"`,
  id: Prisma.sql`"id"`,
};

describe('clientHistorySummary', () => {
  it('counts every group as a row but sums only the counted ones, by currency', () => {
    const summary = clientHistorySummary([
      { currency: 'USD', counted: true, count: 1, amount: '5.00' },
      { currency: 'BYN', counted: true, count: 2, amount: '120.00' },
      { currency: 'BYN', counted: false, count: 3, amount: '999.00' },
    ]);
    expect(summary.totalItems).toBe(6);
    expect(
      summary.totals.map((total) => [
        total.currency,
        total.count,
        total.amount.toFixed(2),
      ]),
    ).toEqual([
      ['BYN', 2, '120.00'],
      ['USD', 1, '5.00'],
    ]);
  });

  it('is empty without rows', () => {
    expect(clientHistorySummary([])).toEqual({ totalItems: 0, totals: [] });
  });
});

describe('history SQL parts', () => {
  it('orders by amount, then date, then id, so pages never overlap', () => {
    const sql = historyOrderSql(
      { orderBy: ClientHistoryOrderBy.AMOUNT, direction: OrderDirection.ASC },
      columns,
    );
    expect(sql.sql).toBe('ORDER BY "amount" ASC, "date" ASC, "id" ASC');
  });

  it('orders by date, then id', () => {
    const sql = historyOrderSql(
      { orderBy: ClientHistoryOrderBy.DATE, direction: OrderDirection.DESC },
      columns,
    );
    expect(sql.sql).toBe('ORDER BY "date" DESC, "id" DESC');
  });

  it('binds the filter values instead of inlining them', () => {
    const from = new Date('2026-11-01T00:00:00.000Z');
    const sql = historyFilterSql(
      { locationId: 'loc', from },
      { locationId: Prisma.sql`"locationId"`, date: Prisma.sql`"date"` },
    );
    expect(sql.values).toEqual(['loc', from]);
    expect(sql.sql).not.toContain('loc"');
    expect(sql.sql).not.toContain("'loc'");
  });

  it('limits to the page', () => {
    expect(historyLimitSql({ page: 3, pageSize: 25 }).values).toEqual([25, 50]);
  });
});
