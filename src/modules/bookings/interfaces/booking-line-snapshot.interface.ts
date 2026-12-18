import { BookingServiceSnapshot } from './booking-service-snapshot.interface.js';

/**
 * A line of a booking selection (docs/booking-party-api.md): the service, its stage and whose
 * it is. A company has a line per person and service.
 */
export interface BookingLineSnapshot extends BookingServiceSnapshot {
  stage: number;
  /** The contact's own line; false - a guest. */
  clientShare: boolean;
  /** People on the line (docs/resources-rental-tech.md, 6): guests of a resource, else 1. */
  people: number;
}
