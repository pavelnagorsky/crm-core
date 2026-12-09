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

/** First day (Monday) of the ISO week that holds the day, `YYYY-MM-DD`. */
export function weekStartDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return TimeUtils.addDaysStr(day, 1 - TimeUtils.isoWeekday(year, month, date));
}

/**
 * The last shift day when it falls within the next 7 days (today included) and no shift follows
 * it, else null. `shiftDays` are the shift days of the master from the start of the week on,
 * at least up to 7 days after `today`.
 */
export function scheduleEndsOn(
  shiftDays: readonly string[],
  today: string,
): string | null {
  if (shiftDays.length === 0) return null;
  const last = shiftDays.reduce((a, b) => (a > b ? a : b));
  const limit = TimeUtils.addDaysStr(today, SCHEDULE_ENDING_DAYS_AHEAD);
  return last >= today && last <= limit ? last : null;
}

/** No shift in the ISO week of `today`. */
export function hasNoShiftsThisWeek(
  shiftDays: readonly string[],
  today: string,
): boolean {
  const start = weekStartDay(today);
  const end = TimeUtils.addDaysStr(start, 6);
  return !shiftDays.some((day) => day >= start && day <= end);
}

/**
 * The first day whose shifts a deactivation removes: tomorrow in the location, today's shift
 * stays. `StaffService.changeStatus` deletes by this day and the status-impact hint shows it.
 */
export function shiftsRemovedFromDay(now: Date, timezone: string): string {
  return TimeUtils.addDaysStr(TimeUtils.zonedDateStr(now, timezone), 1);
}
