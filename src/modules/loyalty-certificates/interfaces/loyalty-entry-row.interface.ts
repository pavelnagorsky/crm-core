import { Prisma } from '@prisma/client';
import { LOYALTY_ENTRY_INCLUDE } from '../constants/certificate-row.include.js';

/** A journal line with its location, client and booking. */
export type LoyaltyEntryRow = Prisma.LoyaltyEntryGetPayload<{
  include: typeof LOYALTY_ENTRY_INCLUDE;
}>;
