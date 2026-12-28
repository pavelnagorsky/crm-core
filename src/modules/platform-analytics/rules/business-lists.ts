import { PlatformBusinessStage } from '@prisma/client';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AnalyticsLeadList } from '../enums/analytics-lead-list.enum.js';
import { AnalyticsMetric } from '../enums/analytics-metric.enum.js';

/** The key of a list in a snapshot. */
export function listKey(
  metric: AnalyticsMetric | AnalyticsLeadList,
  bucket?: string,
): string {
  return bucket === undefined ? metric : `${metric}:${bucket}`;
}

export const idsOf = (rows: readonly PlatformBusinessRow[]) =>
  rows.map(({ id }) => id);

export const isWorking = ({ stage }: PlatformBusinessRow) =>
  stage === PlatformBusinessStage.WORKING;

export const isPayingNow = ({ subscription }: PlatformBusinessRow) =>
  subscription?.isPaying ?? false;

/** Existed at the moment: a deleted business counts until the day it was deleted. */
export const livedAt =
  (moment: Date) =>
  ({ createdAt, deletedAt }: PlatformBusinessRow) =>
    createdAt <= moment && (!deletedAt || deletedAt > moment);

/** The most bookings in 30 days first: the usual order of the lists. */
export function byActivity(
  rows: readonly PlatformBusinessRow[],
): PlatformBusinessRow[] {
  const bookings = (row: PlatformBusinessRow) => row.activity?.bookings30 ?? 0;
  return [...rows].sort(
    (a, b) =>
      bookings(b) - bookings(a) ||
      a.name.localeCompare(b.name, 'ru') ||
      a.id.localeCompare(b.id),
  );
}

/** Ids by a key, in the order of the rows. */
export function idsBy(
  rows: readonly PlatformBusinessRow[],
  keyOf: (row: PlatformBusinessRow) => string,
): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const known = groups.get(key);
    if (known) known.push(row.id);
    else groups.set(key, [row.id]);
  }
  return groups;
}
