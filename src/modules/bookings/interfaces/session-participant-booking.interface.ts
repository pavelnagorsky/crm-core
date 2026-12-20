import { BookingWithItems } from './booking-with-items.interface.js';

/** A booking that is a participant of a group session. */
export interface SessionParticipantBooking extends BookingWithItems {
  groupSessionId: string;
}
