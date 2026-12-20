import { BookingWithItems } from './booking-with-items.interface.js';
import { VisitPaymentSummary } from './visit-payment-summary.interface.js';

export interface GroupSessionParticipant {
  booking: BookingWithItems;
  payment: VisitPaymentSummary;
  /** In the group: booked for every session of the series. */
  permanent: boolean;
}
