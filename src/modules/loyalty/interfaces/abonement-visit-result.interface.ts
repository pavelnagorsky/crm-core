import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

/** An abonement after a VISIT; `started` - the visit started its term (ON_FIRST_VISIT). */
export interface AbonementVisitResult {
  account: LoyaltyAccountWithLocations;
  started: boolean;
}
