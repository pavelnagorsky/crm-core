import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientActivitySegment } from '../enums/client-activity-segment.enum.js';
import { ClientActivityDates } from '../interfaces/client-activity-dates.interface.js';

const DAY_MS = 86_400_000;

/** No future booking and the last visit this many days ago or earlier: gone. */
export const GONE_AFTER_DAYS = 180;
/** The first visit fewer days ago than this: new. */
export const NEW_WITHIN_DAYS = 30;
/** Sleeping after this many days at least, until the client has a rhythm of their own. */
export const NO_RHYTHM_SLEEP_DAYS = 60;
/** Visits from which the interval of the client is a rhythm: one gap between two visits is not. */
export const RHYTHM_FROM_VISITS = 3;
/**
 * Visits from which a client is regular. The segments themselves are one SQL expression,
 * `clientSegmentSql` in `client-list-sql.rules.ts`.
 */
export const REGULAR_FROM_VISITS = 3;

/**
 * Days between the first and the last visit day divided by the gaps between visits, whole
 * days. Null before two visits, and when both fall on one day.
 */
export function averageIntervalDays(
  firstDay: string | null,
  lastDay: string | null,
  visitsCount: number,
): number | null {
  if (!firstDay || !lastDay || visitsCount < 2) return null;
  const days = daysBetween(firstDay, lastDay);
  return days <= 0 ? null : Math.round(days / (visitsCount - 1));
}

/**
 * The days a client turns sleeping and gone without a new booking (docs/ux-redesign-plan.md,
 * R3): sleeping after two of their own intervals, with one or two visits after 60 days at least;
 * gone 180 days after the last visit.
 */
export function clientActivityDates(
  firstDay: string | null,
  lastDay: string | null,
  visitsCount: number,
): ClientActivityDates {
  const avgIntervalDays = averageIntervalDays(firstDay, lastDay, visitsCount);
  if (!lastDay || visitsCount === 0)
    return { avgIntervalDays, sleepingFrom: null, goneFrom: null };
  const ownDays = (avgIntervalDays ?? 0) * 2;
  const sleepDays =
    avgIntervalDays !== null && visitsCount >= RHYTHM_FROM_VISITS
      ? ownDays
      : Math.max(ownDays, NO_RHYTHM_SLEEP_DAYS);
  return {
    avgIntervalDays,
    sleepingFrom: TimeUtils.addDaysStr(lastDay, sleepDays),
    goneFrom: TimeUtils.addDaysStr(lastDay, GONE_AFTER_DAYS),
  };
}

/** The day segments and birthdays count on: the location today the caller sent, else the UTC date. */
export function segmentDay(today: string | undefined, now = new Date()): string {
  return today ?? TimeUtils.dateOnlyStr(now);
}

/** Whole days since the last visit of a sleeping or gone client; null for the others. */
export function sleepingDays(
  lastVisitDay: string | null,
  segment: ClientActivitySegment,
  today: string,
): number | null {
  if (
    !lastVisitDay ||
    (segment !== ClientActivitySegment.SLEEPING &&
      segment !== ClientActivitySegment.GONE)
  )
    return null;
  return daysBetween(lastVisitDay, today);
}

function daysBetween(from: string, to: string): number {
  return Math.round(
    (TimeUtils.dateOnly(to).getTime() - TimeUtils.dateOnly(from).getTime()) /
      DAY_MS,
  );
}
