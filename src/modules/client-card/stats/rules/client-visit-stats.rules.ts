import { TimeUtils } from '../../../../shared/time/time.utils.js';

const DAY_MS = 86_400_000;

/** Whole percent of no-shows among the visits that were due; null when none were. */
export function noShowPercent(
  completed: number,
  noShows: number,
): number | null {
  const due = completed + noShows;
  return due === 0 ? null : Math.round((noShows * 100) / due);
}

/**
 * Days between the first and the last visit divided by the gaps between visits, whole days.
 * Null before two visits, and when the first and the last fall on one calendar day of the zone.
 */
export function averageIntervalDays(
  firstAt: Date | null,
  lastAt: Date | null,
  completed: number,
  timezone: string,
): number | null {
  if (!firstAt || !lastAt || completed < 2) return null;
  const days = Math.round(
    (TimeUtils.dateOnly(TimeUtils.zonedDateStr(lastAt, timezone)).getTime() -
      TimeUtils.dateOnly(TimeUtils.zonedDateStr(firstAt, timezone)).getTime()) /
      DAY_MS,
  );
  return days <= 0 ? null : Math.round(days / (completed - 1));
}
