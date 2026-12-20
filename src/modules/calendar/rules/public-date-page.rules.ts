import { TimeUtils } from '../../../shared/time/time.utils.js';
import { PUBLIC_SLOT_PAGE_DAYS } from '../constants/slot-limits.constants.js';
import { PublicSlotRange } from '../interfaces/public-slot-range.interface.js';

/**
 * The requested page of local dates clamped to the booking window [today, windowEnd]; null when
 * nothing is left. A missing side makes a page of `PUBLIC_SLOT_PAGE_DAYS` with the other one.
 */
export function publicDatePage(
  range: PublicSlotRange,
  today: string,
  windowEnd: string,
): { from: string; to: string } | null {
  const span = PUBLIC_SLOT_PAGE_DAYS - 1;
  const from =
    range.from ?? (range.to ? TimeUtils.addDaysStr(range.to, -span) : today);
  const to = range.to ?? TimeUtils.addDaysStr(from, span);
  const first = from < today ? today : from;
  const last = to > windowEnd ? windowEnd : to;
  return first <= last ? { from: first, to: last } : null;
}
