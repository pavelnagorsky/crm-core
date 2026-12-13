import { BonusAccountLevel } from './bonus-account-level.interface.js';

/** A locked bonus account: its level columns and the balance in whole bonuses. */
export interface BonusAccountState extends BonusAccountLevel {
  balance: number;
}
