import { Prisma } from '@prisma/client';
import { ReleasedAbonementBooking } from '../../bookings/interfaces/released-abonement-booking.interface.js';

/** What «Вернуть» offers (docs/loyalty-stage3-api.md, section 7). */
export interface AbonementRefundPreview {
  price: Prisma.Decimal;
  usedVisits: number;
  byAbonementPrice: Prisma.Decimal;
  byRegularPrice: Prisma.Decimal;
  regularVisitPrice: Prisma.Decimal | null;
  maxAmount: Prisma.Decimal;
  trackingEnabled: boolean;
  releasedBookings: ReleasedAbonementBooking[];
}
