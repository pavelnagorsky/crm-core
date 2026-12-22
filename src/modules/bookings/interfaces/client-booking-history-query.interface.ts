import { ClientHistoryQuery } from '../../../shared/client-history/interfaces/client-history-query.interface.js';
import { BookingStatus } from '../enums/booking-status.enum.js';

/** A page of the bookings of a client. */
export interface ClientBookingHistoryQuery extends ClientHistoryQuery {
  status?: BookingStatus;
}
