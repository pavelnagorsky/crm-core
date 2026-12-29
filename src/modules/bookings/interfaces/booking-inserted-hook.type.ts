import { Prisma } from '@prisma/client';

/** Joins the transaction of a new booking, once it is written. Not called for a repeated request. */
export type BookingInsertedHook = (
  booking: { id: string; brandId: string },
  tx: Prisma.TransactionClient,
) => Promise<void>;
