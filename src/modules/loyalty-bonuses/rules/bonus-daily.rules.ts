import { TimeUtils } from '../../../shared/time/time.utils.js';

/**
 * The latest day whose work at `hour` has come in the zone (docs/loyalty-stage2-api.md, section 9):
 * today from that hour on, yesterday before it. A missed run catches up: the work of a day is due
 * once its hour came, not only at that hour.
 */
export function dueDay(now: Date, timezone: string, hour: number): string {
  const today = TimeUtils.zonedDateStr(now, timezone);
  return TimeUtils.toZonedParts(now, timezone).hour >= hour
    ? today
    : TimeUtils.addDaysStr(today, -1);
}
