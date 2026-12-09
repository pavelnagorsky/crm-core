import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ClientMonthCohortRow } from '../../../bookings/interfaces/client-month-cohort-row.interface.js';
import { sharePct } from '../../../dashboard/rules/analytics-kpi.js';

const DAY_MS = 86_400_000;

export interface CohortMonth {
  month: Date;
  newClients: number;
  /** Null while the window is open (it ends after `now`) or the month had no new clients. */
  returned30Pct: number | null;
  returned60Pct: number | null;
  returned90Pct: number | null;
}

/** Starts of the `count` months ending with the month of `periodEnd` (exclusive), location clock. */
export function cohortMonthStarts(
  periodEnd: Date,
  timezone: string,
  count: number,
): Date[] {
  const last = TimeUtils.toZonedParts(new Date(periodEnd.getTime() - 1), timezone);
  const lastStart = TimeUtils.zonedDayStart(last.year, last.month, 1, timezone);
  return Array.from({ length: count }, (_, i) =>
    TimeUtils.addMonthsInTz(lastStart, i - (count - 1), timezone),
  );
}

/** A share of a month's new clients who came again within `days`; null when that is not yet known. */
function returnedShare(
  returned: number,
  newClients: number,
  monthEnd: Date,
  days: number,
  now: Date,
): number | null {
  if (newClients === 0) return null;
  const closed = monthEnd.getTime() + days * DAY_MS <= now.getTime();
  return closed ? sharePct(returned, newClients) : null;
}

/** Every month of the timeline, empty months with zeros, with its three return shares. */
export function cohortMonths(
  starts: readonly Date[],
  rows: readonly ClientMonthCohortRow[],
  timezone: string,
  now: Date,
): CohortMonth[] {
  const byMonth = new Map(rows.map((row) => [row.month.getTime(), row]));
  return starts.map((month) => {
    const row = byMonth.get(month.getTime());
    const end = TimeUtils.addMonthsInTz(month, 1, timezone);
    const newClients = row?.newClients ?? 0;
    return {
      month,
      newClients,
      returned30Pct: returnedShare(row?.returned30 ?? 0, newClients, end, 30, now),
      returned60Pct: returnedShare(row?.returned60 ?? 0, newClients, end, 60, now),
      returned90Pct: returnedShare(row?.returned90 ?? 0, newClients, end, 90, now),
    };
  });
}
