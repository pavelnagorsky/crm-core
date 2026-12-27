import { ExpiringSubscription } from '../../billing/interfaces/expiring-subscription.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';

/** «Ждём»: who pays now and has not said that they leave, as «Скоро закончится» of «Обзор» counts. */
export function expectedRenewals(
  expiring: readonly ExpiringSubscription[],
  living: readonly PlatformBusinessRow[],
): ExpiringSubscription[] {
  const staying = new Set(
    living.flatMap(({ id, profile }) => (profile?.notRenewingAt ? [] : id)),
  );
  return expiring.filter(
    ({ expected, brandId }) => expected && staying.has(brandId),
  );
}
