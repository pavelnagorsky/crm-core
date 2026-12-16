import { Prisma } from '@prisma/client';
import { BOOKING_PAGE_INCLUDE } from '../constants/booking-channel-includes.js';

/** A booking page with its cover, anchor and active members in order. */
export interface BookingPageWithLocations
  extends Prisma.BookingPageGetPayload<{ include: typeof BOOKING_PAGE_INCLUDE }> {}
