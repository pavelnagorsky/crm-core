import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { averageIntervalDays as averageVisitIntervalDays } from '../../../clients/rules/client-segment.rules.js';

/** Whole percent of no-shows among the visits that were due; null when none were. */
export function noShowPercent(
  completed: number,
  noShows: number,
): number | null {
  const due = completed + noShows;
  return due === 0 ? null : Math.round((noShows * 100) / due);
}

/**
 * The average interval of the client activity read model on calendar days of the zone, so the
 * card and the client list show one number.
 */
export function averageIntervalDays(
  firstAt: Date | null,
  lastAt: Date | null,
  completed: number,
  timezone: string,
): number | null {
  return averageVisitIntervalDays(
    firstAt && TimeUtils.zonedDateStr(firstAt, timezone),
    lastAt && TimeUtils.zonedDateStr(lastAt, timezone),
    completed,
  );
}
