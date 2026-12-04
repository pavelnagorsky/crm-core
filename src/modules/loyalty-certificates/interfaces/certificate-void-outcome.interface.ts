import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';

/** What a void did. */
export interface VoidOutcome {
  /** False for a retry or a certificate that was voided already: nothing changed. */
  changed: boolean;
  before: LoyaltyAccountWithLocations | null;
}
