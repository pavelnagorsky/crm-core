import { ReleasedAbonementBooking } from '../../bookings/interfaces/released-abonement-booking.interface.js';
import { AbonementDetailView } from './abonement-detail-view.interface.js';

/** The card after an operation and the future bookings it took off the abonement. */
export interface AbonementOperationResult {
  view: AbonementDetailView;
  releasedBookings: ReleasedAbonementBooking[];
}
