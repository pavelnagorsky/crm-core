import { ClassifiedTraffic } from '../../booking-traffic/interfaces/classified-traffic.interface.js';
import { ManualCreateBookingDto } from '../dto/manual-create-booking.dto.js';
import { ResolvedBookingChannel } from './resolved-booking-channel.interface.js';

/** A visit to book as its client (online) or as the salon. */
export interface HistoryBookedVisit {
  /** The key of the visit in the plan, `Booking.idempotencyKey`. */
  key: string;
  booking: Omit<ManualCreateBookingDto, 'idempotencyKey' | 'notifyClient'>;
  /** Null: booked in the cabinet. */
  online: { attribution: ResolvedBookingChannel; traffic: ClassifiedTraffic } | null;
}
