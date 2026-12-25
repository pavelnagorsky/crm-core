import { TimeUtils } from '../../../shared/time/time.utils.js';
import { shortClientName } from '../../clients/rules/client-short-name.rules.js';
import { UnansweredRequest } from '../interfaces/unanswered-request.interface.js';
import { UnansweredRequestCandidate } from '../interfaces/unanswered-request-candidate.interface.js';

/** Local hour of the location when the day's unanswered requests are announced. */
export const REQUESTS_UNANSWERED_HOUR = 22;
/** Requests that started this long ago at most can still belong to the location day. */
export const REQUESTS_UNANSWERED_LOOKBACK_MS = 26 * 60 * 60 * 1000;

/**
 * The location day to announce at `now`, or null. The cron runs at minute 0 of every UTC hour,
 * so a location is in the 22:00-22:59 local hour in exactly one run a day (also with a :30 or
 * :45 offset); no state is needed to announce a day once.
 */
export function requestsUnansweredWindow(
  now: Date,
  timezone: string,
): { day: string; from: Date; until: Date } | null {
  const local = TimeUtils.toZonedParts(now, timezone);
  if (local.hour !== REQUESTS_UNANSWERED_HOUR) return null;
  return {
    day: TimeUtils.zonedDateStr(now, timezone),
    from: TimeUtils.zonedDayStart(local.year, local.month, local.day, timezone),
    until: TimeUtils.zonedHourStart(
      local.year,
      local.month,
      local.day,
      REQUESTS_UNANSWERED_HOUR,
      timezone,
    ),
  };
}

/** Requests that start this location day by 22:00, earliest first. */
export function unansweredRequestsOfDay(
  candidates: UnansweredRequestCandidate[],
  window: { from: Date; until: Date },
): UnansweredRequest[] {
  return candidates
    .filter(
      (request) =>
        request.startAt >= window.from && request.startAt <= window.until,
    )
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map((request) => ({
      bookingId: request.id,
      staffUserIds: [
        ...new Set(
          request.items.flatMap((item) =>
            item.staff.userId ? [item.staff.userId] : [],
          ),
        ),
      ],
      clientName: shortClientName(
        request.clientFirstName,
        request.clientLastName,
      ),
      startAt: request.startAt.toISOString(),
    }));
}
