import { TimeUtils } from '../../../shared/time/time.utils.js';
import { WeekSummaryPlace } from '../interfaces/week-summary-place.interface.js';

/** The letter comes on Monday in this hour. */
export const WEEK_SUMMARY_HOUR = 9;

const MONDAY = 1;

/**
 * The Monday (YYYY-MM-DD) whose letter is due for a brand with these zones, or null. Due from 9:00 to the end of Monday
 * in the zone that is the furthest behind: by then the week is over and it is past 9:00 in all the others too.
 */
export function dueMonday(
  timezones: readonly string[],
  now: Date,
): string | null {
  const [last] = timezones
    .map((timezone) => {
      const { year, month, day, hour } = TimeUtils.toZonedParts(now, timezone);
      return {
        date: TimeUtils.zonedDateStr(now, timezone),
        weekday: TimeUtils.isoWeekday(year, month, day),
        hour,
        minutes: TimeUtils.dateToMinutes(now, timezone),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.minutes - b.minutes);
  return last?.weekday === MONDAY && last.hour >= WEEK_SUMMARY_HOUR
    ? last.date
    : null;
}

/** Brands whose letter is due, with their locations, by the Monday. */
export function dueBrands<T extends WeekSummaryPlace>(
  places: readonly T[],
  now: Date,
): { brandId: string; monday: string; places: T[] }[] {
  const byBrand = new Map<string, T[]>();
  for (const place of places)
    byBrand.set(place.brandId, [...(byBrand.get(place.brandId) ?? []), place]);
  return [...byBrand].flatMap(([brandId, own]) => {
    const monday = dueMonday(
      own.map(({ timezone }) => timezone),
      now,
    );
    return monday ? [{ brandId, monday, places: own }] : [];
  });
}
