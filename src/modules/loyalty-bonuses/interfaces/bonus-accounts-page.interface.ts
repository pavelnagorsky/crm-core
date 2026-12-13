import { BonusAccountRow } from './bonus-account-row.interface.js';
import { BonusAccountsContext } from './bonus-accounts-context.interface.js';

export interface BonusAccountsPage {
  rows: BonusAccountRow[];
  totalItems: number;
  context: BonusAccountsContext;
}
