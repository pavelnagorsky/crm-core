import { BookingStatus } from '@prisma/client';

/**
 * A booking item that holds a visit of an abonement: on it, not cancelled or deleted, not a
 * no-show without write-off, and not written off yet (no net VISIT).
 */
export interface AbonementHeldItem {
  bookingItemId: string;
  bookingId: string;
  accountId: string;
  counterId: string;
  startAt: Date;
  status: BookingStatus;
  serviceTitle: string;
  staffName: string;
  locationName: string;
}
