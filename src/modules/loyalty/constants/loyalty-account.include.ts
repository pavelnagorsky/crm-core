import { Prisma } from '@prisma/client';

/** Loads the location snapshot with an account (LoyaltyAccountWithLocations). */
export const LOYALTY_ACCOUNT_INCLUDE = {
  locations: { select: { locationId: true } },
} satisfies Prisma.LoyaltyAccountInclude;
