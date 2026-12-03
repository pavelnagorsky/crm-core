import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

/** An account after an operation and whether the operation changed anything. */
export interface LoyaltyAccountChange {
  account: LoyaltyAccountWithLocations;
  changed: boolean;
}
