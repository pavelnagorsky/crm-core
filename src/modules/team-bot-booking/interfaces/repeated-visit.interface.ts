import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';

/** What of a visit can be booked again. */
export interface RepeatedVisit {
  booking: BookingWithItems;
  serviceIds: string[];
  /** Null: several masters, or theirs does not do it any more. */
  staffId: string | null;
}
