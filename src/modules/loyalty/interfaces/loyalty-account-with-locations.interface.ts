import { LoyaltyAccount } from '@prisma/client';

/** An account with its location snapshot (empty when allLocations). */
export interface LoyaltyAccountWithLocations extends LoyaltyAccount {
  locations: { locationId: string }[];
}
