import { Prisma } from '@prisma/client';
import { elapsedBookingSelect } from '../constants/elapsed-booking.select.js';

/** A visit the auto-completion cron selected: see elapsedBookingSelect. */
export type ElapsedBooking = Prisma.BookingGetPayload<{
  select: typeof elapsedBookingSelect;
}>;
