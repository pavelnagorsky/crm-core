import { BookingStatus } from '@prisma/client';

/** A booking as an action found it, in its domain event; dates ISO. */
export interface BookingBefore {
  clientId?: string | null;
  status: BookingStatus;
  startAt: string;
  endAt: string;
  staffIds: string[];
  serviceIds: string[];
}
