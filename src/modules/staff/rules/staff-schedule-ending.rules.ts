import { TimeUtils } from '../../../shared/time/time.utils.js';

/** Local hour of the location when ending schedules are announced. */
export const SCHEDULE_ENDING_HOUR = 10;
/** The last shift is this many location days ahead. */
export const SCHEDULE_ENDING_DAYS_AHEAD = 7;

/**
 * The day whose last shifts are announced at `now`, or null. The cron runs at minute 0 of every
 * UTC hour, so a location is in the 10:00-10:59 local hour in exactly one run a day (also with
 * a :30 or :45 offset); no state is needed to announce once.
 */
export function scheduleEndingDay(now: Date, timezone: string): string | null {
  if (TimeUtils.toZonedParts(now, timezone).hour !== SCHEDULE_ENDING_HOUR)
    return null;
  return TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(now, timezone),
    SCHEDULE_ENDING_DAYS_AHEAD,
  );
}
