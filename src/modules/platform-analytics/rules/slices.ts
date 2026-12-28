import { KeyCount } from '../../platform-users/interfaces/key-count.interface.js';
import {
  MIN_SHARE_BASE,
  MOSTLY_NO_DATA_PERCENT,
  NO_DATA,
  OTHER,
} from '../constants/analytics.constants.js';
import { AnalyticsSlice } from '../interfaces/analytics-slice.interface.js';

/** A whole percent; null: the base is too small for one. */
export function shareOf(part: number, base: number): number | null {
  return base < MIN_SHARE_BASE ? null : Math.round((part / base) * 100);
}

/**
 * A breakdown with its shares; null: it says nothing, all of it is one value or nearly all has no data. Empty values are
 * left out. Without `inOrder` the biggest go first; the rest and the unknown are last.
 */
export function slices(
  counts: readonly KeyCount[],
  { inOrder = false } = {},
): AnalyticsSlice[] | null {
  const present = counts.filter(({ count }) => count > 0);
  const total = present.reduce((sum, { count }) => sum + count, 0);
  const unknown = present.find(({ key }) => key === NO_DATA)?.count ?? 0;
  if (present.length < 2 || unknown * 100 >= total * MOSTLY_NO_DATA_PERCENT)
    return null;
  const rank = ({ key }: KeyCount) =>
    key === NO_DATA ? 2 : key === OTHER ? 1 : 0;
  return present
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (inOrder ? 0 : b.count - a.count || a.key.localeCompare(b.key, 'ru')),
    )
    .map(({ key, count }) => ({ key, count, share: shareOf(count, total) }));
}
