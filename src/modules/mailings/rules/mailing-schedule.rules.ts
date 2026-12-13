import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  MAILING_SCHEDULE_FROM_HOUR,
  MAILING_SCHEDULE_MAX_DAYS,
  MAILING_SCHEDULE_MIN_MINUTES,
  MAILING_SCHEDULE_TO_HOUR,
} from '../constants/mailing.constants.js';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/**
 * A one-off mailing may be planned from 10 minutes to 30 days ahead, from 9:00 to 21:00 by the
 * clock of `timezone` (docs/mailings-api.md, section 3.6).
 */
export function scheduleValid(scheduledAt: Date, now: Date, timezone: string): boolean {
  const ahead = scheduledAt.getTime() - now.getTime();
  if (ahead < MAILING_SCHEDULE_MIN_MINUTES * MINUTE_MS) return false;
  if (ahead > MAILING_SCHEDULE_MAX_DAYS * DAY_MS) return false;
  const { hour, minute } = TimeUtils.toZonedParts(scheduledAt, timezone);
  const minutes = hour * 60 + minute;
  return (
    minutes >= MAILING_SCHEDULE_FROM_HOUR * 60 && minutes <= MAILING_SCHEDULE_TO_HOUR * 60
  );
}
