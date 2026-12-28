import { PlatformUserBusiness } from './platform-user-business.interface.js';
import { PlatformUserRow } from './platform-user-row.interface.js';

export interface PlatformUserListItem extends PlatformUserRow {
  businesses: PlatformUserBusiness[];
}
