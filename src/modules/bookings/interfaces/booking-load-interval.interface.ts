import { Prisma } from '@prisma/client';

/** A service item that contributes time and revenue to the occupancy calculation. */
export interface BookingLoadInterval {
  id: string;
  bookingId: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
  serviceAmount: Prisma.Decimal;
  /** The line of a participant brings revenue; the time is of the session. */
  groupSessionId: string | null;
}
