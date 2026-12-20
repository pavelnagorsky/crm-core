import { BookingStatus } from '@prisma/client';

/** A booking as client SMS need it: the current state at the moment of queueing. */
export interface SmsBooking {
  id: string;
  locationId: string;
  status: BookingStatus;
  startAt: Date;
  createdAt: Date;
  clientPhone: string | null;
  clientFirstName: string;
  clientLastName: string;
  staffNames: string[];
  /** Title of the first service: the only one of a group session participant. */
  serviceTitle: string;
  cancellationReason: string | null;
}
