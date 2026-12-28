import { BillingPeriod, PlatformFeature } from '@prisma/client';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import {
  MONTHLY_PAYMENTS_MORE_THAN,
  TEAM_WITHOUT_SMS_FROM,
} from '../constants/analytics.constants.js';
import { AnalyticsLeadList as List } from '../enums/analytics-lead-list.enum.js';
import { byActivity, idsOf, isPayingNow, isWorking } from './business-lists.js';

/** «Где дожать» over the living businesses. `used`: who used a feature in the last 30 days. */
export function leadLists(
  rows: readonly PlatformBusinessRow[],
  used: ReadonlyMap<PlatformFeature, readonly string[]>,
  monthlyPayments: ReadonlyMap<string, number>,
): Record<List, string[]> {
  const uses = (feature: PlatformFeature) => {
    const ids = new Set(used.get(feature));
    return ({ id }: PlatformBusinessRow) => ids.has(id);
  };
  const books = uses(PlatformFeature.ONLINE_BOOKING);
  const texts = uses(PlatformFeature.SMS);
  const pick = (matches: (row: PlatformBusinessRow) => boolean) =>
    idsOf(byActivity(rows.filter(matches)));
  const endsAt = ({ subscription }: PlatformBusinessRow) =>
    subscription?.accessEndsAt.getTime() ?? Infinity;
  return {
    // Whose access ends sooner is called first.
    [List.WORKING_NOT_PAYING]: idsOf(
      byActivity(
        rows.filter((row) => isWorking(row) && !isPayingNow(row)),
      ).sort((a, b) =>
        endsAt(a) < endsAt(b) ? -1 : endsAt(a) > endsAt(b) ? 1 : 0,
      ),
    ),
    [List.OVER_LIMIT]: pick((row) => row.subscription?.overLimit ?? false),
    [List.NO_ONLINE_BOOKING]: pick((row) => isWorking(row) && !books(row)),
    [List.TEAM_WITHOUT_SMS]: pick(
      (row) =>
        isWorking(row) &&
        row.staff.people >= TEAM_WITHOUT_SMS_FROM &&
        !texts(row),
    ),
    [List.MONTHLY_FOR_LONG]: pick(
      (row) =>
        isPayingNow(row) &&
        row.subscription!.billingPeriod === BillingPeriod.MONTH &&
        (monthlyPayments.get(row.id) ?? 0) > MONTHLY_PAYMENTS_MORE_THAN,
    ),
  };
}
