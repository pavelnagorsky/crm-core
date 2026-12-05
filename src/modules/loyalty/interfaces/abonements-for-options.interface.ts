import { Prisma } from '@prisma/client';

/** How LoyaltyFacade.abonementsFor reads. */
export interface AbonementsForOptions {
  /** The booking being priced again: its own items hold no visits. */
  excludeBookingId?: string | null;
  /** Read in this transaction (after the accounts are locked, the reserve is fresh). */
  tx?: Prisma.TransactionClient;
}
