import { ExpiringSubscription } from '../../billing/interfaces/expiring-subscription.interface.js';
import { Money } from '../../billing/interfaces/money.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';

export interface PlatformExpiring {
  items: {
    business: PlatformBusinessRow;
    subscription: ExpiringSubscription;
  }[];
  /** «Ожидаем» from all of them, a sum for each currency. */
  expected: Money[];
}
