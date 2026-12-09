import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ClientMoneyDocument } from '../../../orders/aggregates/interfaces/client-money-document.interface.js';
import { ClientMonthStats } from '../interfaces/client-month-stats.interface.js';
import { clientDocumentDue } from '../../../orders/aggregates/rules/client-spend.rules.js';

export const CLIENT_MONTHS = 12;

function monthKey(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

/** The calendar month of an instant in the zone, as yyyy-MM. */
export function zonedMonth(date: Date, timezone: string): string {
  const parts = TimeUtils.toZonedParts(date, timezone);
  return monthKey(parts.year, parts.month);
}

/** The months ending with the current one in the zone, oldest first. */
export function lastMonths(
  now: Date,
  timezone: string,
  count = CLIENT_MONTHS,
): string[] {
  const parts = TimeUtils.toZonedParts(now, timezone);
  const current = parts.year * 12 + (parts.month - 1);
  return Array.from({ length: count }, (_, index) => {
    const value = current - (count - 1 - index);
    return monthKey(Math.floor(value / 12), (value % 12) + 1);
  });
}

/**
 * Visits and money of the last months by calendar month of the zone: a visit by its start, a
 * sale by its date, returns of the order deducted. Documents outside the window are ignored.
 */
export function monthlyStats(
  documents: readonly ClientMoneyDocument[],
  now: Date,
  timezone: string,
): ClientMonthStats[] {
  const months = new Map<
    string,
    { visits: number; money: Map<string, Prisma.Decimal> }
  >(
    lastMonths(now, timezone).map((month) => [
      month,
      { visits: 0, money: new Map() },
    ]),
  );
  for (const document of documents) {
    const bucket = months.get(zonedMonth(document.at, timezone));
    if (!bucket) continue;
    if (document.isVisit) bucket.visits += 1;
    bucket.money.set(
      document.currency,
      (bucket.money.get(document.currency) ?? MoneyUtils.decimal(0)).plus(
        clientDocumentDue(document),
      ),
    );
  }
  return [...months].map(([month, bucket]) => ({
    month,
    visits: bucket.visits,
    money: [...bucket.money]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currency, amount]) => ({ currency, amount })),
  }));
}
