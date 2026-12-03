import { Client } from '@prisma/client';
import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

/** What CertificateBriefDto is built from. */
export interface CertificateBriefView {
  account: LoyaltyAccountWithLocations;
  /** Displayed code: K7M-4QX2. */
  code: string;
  expiringSoon: boolean;
  client: Pick<Client, 'id' | 'firstName' | 'lastName' | 'phone'> | null;
}
