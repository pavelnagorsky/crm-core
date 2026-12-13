import { BonusLineRequest } from './bonus-line-request.interface.js';
import { LoyaltyEntryMeta } from './loyalty-entry-meta.interface.js';

/** Bonus lines of one client in one change; the caller holds the locks of `lockBonusAccounts`. */
export interface WriteBonusLinesInput {
  brandId: string;
  clientId: string;
  /** Brand currency, for a new account. */
  currency: string;
  lines: BonusLineRequest[];
  meta: LoyaltyEntryMeta;
}
