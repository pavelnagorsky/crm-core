import { BookingPageWithLocations } from './booking-page-with-locations.interface.js';

/** A published page found by a slug: `moved` when the slug is a former address of the page. */
export interface PublishedBookingPageMatch {
  page: BookingPageWithLocations;
  moved: boolean;
}
