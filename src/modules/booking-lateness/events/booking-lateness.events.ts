import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** The client has told the bot that they are late. Subject: the booking. */
export const BookingClientLate = defineDomainEvent<{
  bookingId: string;
  minutes: number;
  /** The start of the visit it was said about. */
  startAt: string;
}>('booking.client-late');

/** The salon waits for the late client. Subject: the booking. */
export const BookingLateAnswered = defineDomainEvent<{
  bookingId: string;
  /** Null: the chat is gone. */
  chatId: string | null;
  minutes: number;
}>('booking.late-answered');
