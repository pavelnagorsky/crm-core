import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SeriesRule } from '../interfaces/series-rule.interface.js';
import { SessionInterval } from '../interfaces/session-interval.interface.js';

const MINUTE_MS = 60_000;

/** Days of the rule from `from` to `to`, YYYY-MM-DD inclusive. */
export function seriesDates(
  rule: SeriesRule,
  from: string,
  to: string,
): string[] {
  const first = from > rule.startsOn ? from : rule.startsOn;
  const last = rule.endsOn !== null && rule.endsOn < to ? rule.endsOn : to;
  return TimeUtils.enumerateDates(first, last).filter((date) => {
    const [year, month, day] = date.split('-').map(Number);
    return rule.weekdays.includes(TimeUtils.isoWeekday(year, month, day));
  });
}

/** A session keeps its wall time on every date, whatever the clock change does to the instant. */
export function sessionInterval(
  date: string,
  startMinute: number,
  durationMinutes: number,
  timezone: string,
): SessionInterval {
  const startAt = TimeUtils.localToUtc(
    `${date}T${TimeUtils.minutesToHHmm(startMinute)}:00`,
    timezone,
  );
  return {
    startAt,
    endAt: new Date(startAt.getTime() + durationMinutes * MINUTE_MS),
  };
}
