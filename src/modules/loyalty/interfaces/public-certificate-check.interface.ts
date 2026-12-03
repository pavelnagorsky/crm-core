import { PublicCertificateStatus } from '../enums/public-certificate-status.enum.js';
import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

/** A found certificate with its status at the location of the guest. */
export interface PublicCertificateCheck {
  account: LoyaltyAccountWithLocations;
  status: PublicCertificateStatus;
}
