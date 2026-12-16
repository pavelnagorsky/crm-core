import { BookingPage } from '@prisma/client';

/** The network page of a brand as a location of the brand sees it. */
export interface BookingNetworkPageSummary {
  page: BookingPage;
  locationCount: number;
  includesLocation: boolean;
}
