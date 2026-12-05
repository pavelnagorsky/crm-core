import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';

/** What the freeze rules need of an abonement. Days are calendar days "YYYY-MM-DD". */
export interface AbonementFreezeState {
  status: LoyaltyAccountStatus;
  /** Null - the term has not started. */
  validFrom: string | null;
  validUntil: string | null;
  freezeMaxTimes: number;
  freezeMaxDays: number;
  freezes: { id: string; startDate: string; endDate: string; days: number }[];
}
