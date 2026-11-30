import { TimeUtils } from '../../../../shared/time/time.utils.js';

/** UTC bounds of the day filter: `from` inclusive, `to` exclusive; a missing day leaves a side open. */
export function clientHistoryRange(
  dateFrom: string | undefined,
  dateTo: string | undefined,
  timezone: string,
): { from?: Date; to?: Date } {
  const { gte, lt } = TimeUtils.zonedDaysRange(dateFrom, dateTo, timezone);
  return { from: gte, to: lt };
}

/** The requested zone, else the zone of the first location of the brand, else UTC. */
export function clientHistoryTimezone(
  requested: string | undefined,
  firstLocationTimezone: string | undefined,
): string {
  return requested ?? firstLocationTimezone ?? 'UTC';
}
