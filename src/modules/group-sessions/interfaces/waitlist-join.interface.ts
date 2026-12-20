import { Prisma } from '@prisma/client';

/** A guest joining the waitlist, checked by bookings. */
export type WaitlistJoin = Omit<
  Prisma.GroupWaitlistEntryUncheckedCreateInput,
  'id' | 'status' | 'failReason' | 'bookingId' | 'createdAt' | 'updatedAt'
>;
