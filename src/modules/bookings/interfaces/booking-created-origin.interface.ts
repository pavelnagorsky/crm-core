import { BookingEventOrigin } from '../enums/booking-event-origin.enum.js';

/** What made a new booking besides a person, in its event. */
export interface BookingCreatedOrigin {
  origin?: BookingEventOrigin;
  /** The system booked a permanent member at the usual price: the abonement paid the session before. */
  abonementRanOut?: boolean;
}
