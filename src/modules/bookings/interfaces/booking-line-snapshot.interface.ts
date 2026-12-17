import { BookingServiceSnapshot } from './booking-service-snapshot.interface.js';

/** A line of a booking selection: the service and its stage (docs/booking-stages-api.md). */
export interface BookingLineSnapshot extends BookingServiceSnapshot {
  stage: number;
}
