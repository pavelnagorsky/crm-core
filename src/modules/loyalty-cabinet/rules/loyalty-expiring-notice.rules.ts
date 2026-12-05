import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LOYALTY_EXPIRING_NOTICE_HOUR } from '../constants/loyalty-cabinet.constants.js';

/** The expiring notice goes from 12:00 of the account zone, not earlier in the day. */
export function isExpiringNoticeTime(now: Date, timezone: string): boolean {
  return TimeUtils.toZonedParts(now, timezone).hour >= LOYALTY_EXPIRING_NOTICE_HOUR;
}
