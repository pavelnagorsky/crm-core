import { ClientTopItem } from '../interfaces/client-top-item.interface.js';
import { ClientTopSource } from '../interfaces/client-top-source.interface.js';

export const CLIENT_TOP_LIMIT = 5;

/**
 * Merges the rows of one entity across locations of the same currency, takes the title of the
 * latest, and keeps the biggest by money. Different currencies stay apart, a row of a location
 * with no known currency is dropped.
 */
export function topItems(
  rows: readonly ClientTopSource[],
  currencyByLocation: ReadonlyMap<string, string>,
  limit = CLIENT_TOP_LIMIT,
): ClientTopItem[] {
  const merged = new Map<string, ClientTopItem & { lastAt: Date }>();
  for (const row of rows) {
    const currency = currencyByLocation.get(row.locationId);
    if (!currency) continue;
    const key = `${currency}|${row.id ?? `title:${row.title}`}`;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, {
        id: row.id,
        title: row.title,
        unit: row.unit,
        count: row.count,
        amount: row.amount,
        currency,
        lastAt: row.lastAt,
      });
      continue;
    }
    current.count = current.count.plus(row.count);
    current.amount = current.amount.plus(row.amount);
    if (row.lastAt > current.lastAt) {
      current.title = row.title;
      current.lastAt = row.lastAt;
    }
  }
  return [...merged.values()]
    .sort(
      (left, right) =>
        right.amount.comparedTo(left.amount) ||
        right.count.comparedTo(left.count) ||
        left.title.localeCompare(right.title) ||
        left.currency.localeCompare(right.currency),
    )
    .slice(0, limit)
    .map(({ lastAt: _lastAt, ...item }) => item);
}
