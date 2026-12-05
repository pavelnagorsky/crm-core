import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

/** The account after a REDEEM. */
export interface RedeemResult {
  account: LoyaltyAccountWithLocations;
  /** The payment linked the certificate to the order client. */
  linkedClient: boolean;
}
