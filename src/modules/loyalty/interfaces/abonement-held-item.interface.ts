import { BookingStatus } from '@prisma/client';

/**
 * A booking item that holds a visit of an abonement (docs/loyalty-stage3-api.md, section 5,
 * «Резерв»): see `AbonementReserveQuery` for the rule.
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
