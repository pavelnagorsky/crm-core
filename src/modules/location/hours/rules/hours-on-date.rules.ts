import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { HoursOverride } from '../interfaces/hours-override.interface.js';
import { LocationHoursDate } from '../interfaces/location-hours-date.interface.js';
import { LocationHours } from '../interfaces/location-hours.interface.js';

const WEEK_DAYS = 7;

function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return TimeUtils.isoWeekday(year, month, day);
}

function wins(candidate: HoursOverride, current: HoursOverride): boolean {
  if (candidate.dateFrom !== current.dateFrom)
    return candidate.dateFrom > current.dateFrom;
  const candidateBounded = candidate.dateTo !== null;
  if (candidateBounded !== (current.dateTo !== null)) return candidateBounded;
  return candidate.createdAt > current.createdAt;
}

/**
 * The special hours in force on `date` (docs/resources-rental-tech.md, 4.1): of those covering it, the latest
 * `dateFrom`; on a tie bounded ones before open-ended, then the newer one.
 */
export function overrideOn(
  overrides: readonly HoursOverride[],
  date: string,
): HoursOverride | null {
  let best: HoursOverride | null = null;
  for (const override of overrides) {
    if (override.dateFrom > date) continue;
    if (override.dateTo !== null && override.dateTo < date) continue;
    if (!best || wins(override, best)) best = override;
  }
  return best;
}

/** The location hours on `date`. */
export function locationHoursOn(hours: LocationHours, date: string): LocationHoursDate {
  const weekday = weekdayOf(date);
  const override = overrideOn(hours.overrides, date);
  const days = override ? override.days : hours.week;
  const day = days.find((item) => item.weekday === weekday) ?? null;
  return { date, day, closed: override !== null && day === null };
}

/** The location hours on each date from `from` to `to`, YYYY-MM-DD inclusive. */
export function hoursByDate(
  hours: LocationHours,
  from: string,
  to: string,
): LocationHoursDate[] {
  return TimeUtils.enumerateDates(from, to).map((date) => locationHoursOn(hours, date));
}

/**
 * Whether the location has hours on some day from `today` on. Between two neighbouring borders of special hours the
 * same hours are in force, so a week from each border shows every weekday they have.
 */
export function hasHoursFrom(hours: LocationHours, today: string): boolean {
  const borders = new Set([today]);
  for (const override of hours.overrides) {
    if (override.dateFrom > today) borders.add(override.dateFrom);
    if (override.dateTo !== null && override.dateTo >= today)
      borders.add(TimeUtils.addDaysStr(override.dateTo, 1));
  }
  for (const border of borders)
    for (let offset = 0; offset < WEEK_DAYS; offset++)
      if (locationHoursOn(hours, TimeUtils.addDaysStr(border, offset)).day) return true;
  return false;
}
