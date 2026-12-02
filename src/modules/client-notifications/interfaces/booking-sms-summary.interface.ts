import { BookingSmsDto } from '../dto/booking-sms.dto.js';

/** SMS of a booking for the booking screens. */
export interface BookingSmsSummary {
  /** The last SMS failed, was not delivered or its fate is unknown. */
  problem: boolean;
  /** The last five, newest first. */
  recent: BookingSmsDto[];
}
