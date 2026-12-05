import { AbonementFreeze } from '@prisma/client';
import { LoyaltyAccountWithLocations } from './loyalty-account-with-locations.interface.js';

/** An abonement after a freeze or its early end; `changed` false when the end stayed the same. */
export interface AbonementFreezeResult {
  account: LoyaltyAccountWithLocations;
  freeze: AbonementFreeze;
  changed: boolean;
}
