import { Booking } from '@prisma/client';

/** How the client of a booking can be reached, and when the visit is. */
export type ClientNoticeContact = Pick<
  Booking,
  'startAt' | 'clientEmail' | 'clientPhone'
>;
