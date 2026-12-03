import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { PaymentChange } from '../../payments/interfaces/payment-change.interface.js';

/** What a void did, for the work after its commit. */
export interface VoidOutcome {
  /** False for a retry or a certificate that was voided already: nothing changed. */
  changed: boolean;
  before: LoyaltyAccountWithLocations | null;
  refund: PaymentChange | null;
}
