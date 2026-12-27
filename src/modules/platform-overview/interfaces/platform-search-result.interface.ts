import { FoundPayment } from '../../billing/interfaces/found-payment.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { PlatformUserListItem } from '../../platform-users/interfaces/platform-user-list-item.interface.js';

export interface PlatformSearchResult {
  businesses: PlatformBusinessRow[];
  users: PlatformUserListItem[];
  payments: (FoundPayment & { businessName: string | null })[];
}
