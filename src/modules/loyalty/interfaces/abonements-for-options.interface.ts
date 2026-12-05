import { Prisma } from '@prisma/client';

/** How the abonements of a client and their reserve are read. */
export interface AbonementsForOptions {
  /** The booking being priced or edited: its own items hold no visits. */
  excludeBookingId?: string | null;
  /** Read in this transaction (after the accounts are locked, the reserve is fresh). */
  tx?: Prisma.TransactionClient;
}
