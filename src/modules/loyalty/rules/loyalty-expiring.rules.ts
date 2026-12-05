import { Prisma } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CERTIFICATE_EXPIRING_DAYS } from '../constants/loyalty.constants.js';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { certificateToday } from './certificate-validity.rules.js';

/**
 * Accounts that are «Истекает» (certificates and abonements alike): ACTIVE with the last day at
 * most 14 days from today. Today is counted in the zone of each account, so the filter is one
 * branch per zone present. An abonement whose term has not started (no last day) never matches.
 */
export function expiringWhere(
  timezones: readonly string[],
  now: Date,
): Prisma.LoyaltyAccountWhereInput {
  return {
    status: LoyaltyAccountStatus.ACTIVE,
    OR: timezones.length
      ? timezones.map((timezone) => ({
          timezone,
          validUntil: {
            lte: TimeUtils.dateOnly(
              TimeUtils.addDaysStr(
                certificateToday(now, timezone),
                CERTIFICATE_EXPIRING_DAYS,
              ),
            ),
          },
        }))
      : [{ id: { in: [] } }],
  };
}
