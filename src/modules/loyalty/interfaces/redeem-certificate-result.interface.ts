import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

export interface RedeemCertificateResult {
  account: LoyaltyAccountWithLocations;
  /** The payment linked the certificate to the order client. */
  linkedClient: boolean;
}
