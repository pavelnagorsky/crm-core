import { TimeUtils } from '../../../shared/time/time.utils.js';
import { locationHoursOn } from '../../location/hours/rules/hours-on-date.rules.js';
import { MINUTE_MS } from '../constants/conversation.constants.js';
import { TimeSpan } from '../interfaces/time-span.interface.js';
import { WorkSchedule } from '../interfaces/work-schedule.interface.js';

/** A location closed for longer has no working time to count. */
const HORIZON_DAYS = 60;
const DAY_MINUTES = 24 * 60;

/** `minutes` of working time after `since`; null: the location does not open again. */
export function workingDeadline(
  schedule: WorkSchedule,
  since: Date,
  minutes: number,
): Date | null {
  let left = minutes * MINUTE_MS;
  for (const { from, to } of openSpans(schedule, since)) {
    const start = Math.max(from.getTime(), since.getTime());
    if (start + left <= to.getTime()) return new Date(start + left);
    left -= to.getTime() - start;
  }
  return null;
}

/** When the working time that goes on at `at` ends; null: the location is closed then. */
export function closingTime(schedule: WorkSchedule, at: Date): Date | null {
  const next = firstSpan(schedule, at);
  return next && next.from <= at ? next.to : null;
}

/** When a location closed at `at` opens; null: it is open, or does not open again. */
export function openingTime(schedule: WorkSchedule, at: Date): Date | null {
  const next = firstSpan(schedule, at);
  return next && next.from > at ? next.from : null;
}

function firstSpan(schedule: WorkSchedule, at: Date): TimeSpan | null {
  for (const span of openSpans(schedule, at)) return span;
  return null;
}

/** Working time that ends after `since`; days that go on past midnight without a break are one span. */
function* openSpans(
  { hours, timezone }: WorkSchedule,
  since: Date,
): Generator<TimeSpan> {
  // Nobody has filled the hours in: only the clock is left.
  const isUnknown = !hours.week.length && !hours.overrides.length;
  const today = TimeUtils.zonedDateStr(since, timezone);
  let open: TimeSpan | null = null;
  for (let offset = -1; offset <= HORIZON_DAYS; offset++) {
    const date = TimeUtils.addDaysStr(today, offset);
    const day = isUnknown
      ? { openMinute: 0, closeMinute: DAY_MINUTES }
      : locationHoursOn(hours, date).day;
    if (!day) continue;
    const from = instantOf(date, day.openMinute, timezone);
    const to = instantOf(date, day.closeMinute, timezone);
    if (open && from <= open.to) {
      if (to > open.to) open.to = to;
      continue;
    }
    if (open && open.to > since) yield open;
    open = { from, to };
  }
  if (open && open.to > since) yield open;
}

function instantOf(date: string, minute: number, timezone: string): Date {
  const day = TimeUtils.addDaysStr(date, Math.floor(minute / DAY_MINUTES));
  return TimeUtils.localToUtc(
    `${day}T${TimeUtils.minutesToHHmm(minute % DAY_MINUTES)}:00`,
    timezone,
  );
}
