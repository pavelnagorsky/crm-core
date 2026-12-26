import { Prisma } from '@prisma/client';

/** Bookings clients made themselves (page, widget, bot) in a period, by when they were made. */
export interface OnlineBookingTotals {
  bookings: number;
  /** Of them, the visits that were completed. */
  came: number;
  /** Of them, the bookings that brought a new client. */
  newClients: number;
  /** Money of the completed ones. */
  revenue: Prisma.Decimal;
  /** Of them, made through a booking page or widget: only those come after a view. */
  viaPages: { bookings: number; came: number };
}
