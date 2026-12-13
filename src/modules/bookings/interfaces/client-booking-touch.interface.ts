import { BookingStatus, Prisma } from '@prisma/client';

/** A booking of a client, as mailing attribution reads it. */
export interface ClientBookingTouch {
  id: string;
  clientId: string;
  locationId: string;
  createdAt: Date;
  startAt: Date;
  status: BookingStatus;
  /** The sum of its services after discounts; null unless the visit is completed. */
  revenue: Prisma.Decimal | null;
}
