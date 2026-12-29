import { MoneyUtils } from '../../../shared/money/money.utils.js';
import {
  addLoad,
  noLoad,
} from '../../occupancy/calculators/load-accumulators.js';
import { LocationTotals } from '../interfaces/location-totals.interface.js';

/** Null for different currencies. A location without a past has no comparison, so the whole has none either. */
export function sumTotals(
  rows: readonly LocationTotals[],
): LocationTotals | null {
  const [first] = rows;
  if (!first || rows.some(({ currency }) => currency !== first.currency))
    return null;
  const sum = (field: 'visits' | 'newClients' | 'cancelled' | 'noShow') =>
    rows.reduce((all, row) => all + row[field], 0);
  const load = noLoad();
  for (const row of rows) addLoad(load, row.load);
  const before = rows.map((row) => row.before);
  return {
    currency: first.currency,
    revenue: rows.reduce(
      (all, row) => all.plus(row.revenue),
      MoneyUtils.decimal(0),
    ),
    visits: sum('visits'),
    newClients: sum('newClients'),
    cancelled: sum('cancelled'),
    noShow: sum('noShow'),
    load,
    before: before.every((row) => row !== null)
      ? before.reduce(
          (all, row) => ({
            revenue: all.revenue.plus(row.revenue),
            visits: all.visits + row.visits,
          }),
          { revenue: MoneyUtils.decimal(0), visits: 0 },
        )
      : null,
  };
}
