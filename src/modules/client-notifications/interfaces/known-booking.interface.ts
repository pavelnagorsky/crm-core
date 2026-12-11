import { BookingStatus, Prisma } from '@prisma/client';

/** A booking as the client knows it: what was last told to them, or what they saw themselves. */
export interface KnownBooking {
  status: BookingStatus;
  startAt: Date;
  /** Services total (customPrice ?? chargedPrice), for the "was" price. */
  total: Prisma.Decimal;
}
