import { KnownBooking } from './known-booking.interface.js';

/** What a message is about, beside the booking itself. */
export interface NoticeCause {
  /** Id of the domain event: its message to one client goes once. */
  eventId: string;
  /** The booking as the client knew it before. */
  known?: KnownBooking | null;
}
