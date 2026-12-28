import { BookingStatus } from '@prisma/client';

/** What the choice of a channel needs of a booking. */
export interface MessageBooking {
  /** Null: the booking is not written yet. */
  id: string | null;
  locationId: string;
  status: BookingStatus;
  startAt: Date;
  clientId: string | null;
  clientPhone: string | null;
}
