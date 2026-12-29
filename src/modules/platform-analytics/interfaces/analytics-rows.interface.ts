import { PaymentWithMoney } from '../../billing/interfaces/payment-with-money.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { PlatformUserListItem } from '../../platform-users/interfaces/platform-user-list-item.interface.js';
import { AnalyticsRowKind } from '../enums/analytics-row-kind.enum.js';

/** A page of the list behind a number. */
export type AnalyticsRows = { totalItems: number } & (
  | { kind: AnalyticsRowKind.BUSINESSES; items: PlatformBusinessRow[] }
  | { kind: AnalyticsRowKind.PEOPLE; items: PlatformUserListItem[] }
  | {
      kind: AnalyticsRowKind.PAYMENTS;
      items: { payment: PaymentWithMoney; brandName: string | null }[];
    }
);
