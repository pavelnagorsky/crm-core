import { BookingPage } from '@prisma/client';

/** The page of the launch screen of a location with the path its link leads to. */
export interface SetupBookingPageRef {
  page: BookingPage;
  path: string;
}
