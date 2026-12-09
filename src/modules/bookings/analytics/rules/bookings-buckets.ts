import { BookingStatus } from '@prisma/client';
import { sumByBucket } from '../../../dashboard/rules/analytics-kpi.js';
import { SeriesRow } from '../../interfaces/series-row.interface.js';

export interface BookingsBuckets {
  total: number[];
  completed: number[];
  upcoming: number[];
  cancelled: number[];
  noShow: number[];
  /** Price of cancelled and no-show bookings. */
  lostRevenue: number[];
}

const UPCOMING: readonly (BookingStatus | null)[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

/** Counts by status per timeline bucket, from the series rows of the period. */
export function bookingsBuckets(
  starts: readonly Date[],
  rows: readonly SeriesRow[],
): BookingsBuckets {
  const counts = (statuses?: readonly (BookingStatus | null)[]) =>
    sumByBucket(
      starts,
      statuses ? rows.filter((row) => statuses.includes(row.status)) : rows,
      (row) => row.count,
    );
  return {
    total: counts(),
    completed: counts([BookingStatus.COMPLETED]),
    upcoming: counts(UPCOMING),
    cancelled: counts([BookingStatus.CANCELLED]),
    noShow: counts([BookingStatus.NO_SHOW]),
    lostRevenue: sumByBucket(
      starts,
      rows.filter(
        (row) =>
          row.status === BookingStatus.CANCELLED ||
          row.status === BookingStatus.NO_SHOW,
      ),
      (row) => +row.revenue.toFixed(2),
    ),
  };
}
