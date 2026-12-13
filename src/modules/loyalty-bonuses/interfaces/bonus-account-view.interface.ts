import { LoyaltyLevel } from '@prisma/client';
import { BonusAccountRow } from './bonus-account-row.interface.js';
import { BonusNextLevel } from './bonus-next-level.interface.js';

/** A row of the bonus accounts list with what is derived from the program. */
export interface BonusAccountView {
  row: BonusAccountRow;
  /** Null: the program was never set up. */
  level: LoyaltyLevel | null;
  expiringSoon: boolean;
  /** Money with two decimals. */
  spend12m: string;
  nextLevel: BonusNextLevel | null;
}
