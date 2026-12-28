import {
  notBoughtAt,
  notRenewedAt,
} from '../../billing/rules/platform-money.rules.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { AnalyticsLoss } from '../enums/analytics-loss.enum.js';
import { AnalyticsLossFact } from '../interfaces/analytics-loss-fact.interface.js';

/**
 * «Не продлили» and «Не купили» of a period by the day they became so, the latest first. A business that came back is not
 * lost, one deleted before that day was not there to be lost.
 */
export function lostBusinesses(
  rows: readonly PlatformBusinessRow[],
  { from }: { from: Date },
  now: Date,
): AnalyticsLossFact[] {
  return rows
    .flatMap(({ id, subscription, profile, deletedAt }) => {
      if (!subscription) return [];
      const unpaid = notBoughtAt(subscription);
      const lostAt =
        unpaid ?? notRenewedAt(subscription, profile?.notRenewingAt ?? null);
      if (!lostAt) return [];
      if (lostAt < from || lostAt > now || (deletedAt && deletedAt < lostAt))
        return [];
      const loss = unpaid
        ? AnalyticsLoss.NOT_BOUGHT
        : AnalyticsLoss.NOT_RENEWED;
      return [{ brandId: id, loss, lostAt }];
    })
    .sort((a, b) => b.lostAt.getTime() - a.lostAt.getTime());
}
