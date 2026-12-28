/**
 * Messages of the bot of a salon about bookings (`ClientBotMessage.kind`). The values carry a prefix: kinds are shared by
 * all modules, and the bot has a message of its own about its move.
 */
export enum BookingMessageKind {
  /** What the person did, on the page or in the bot. */
  BOOKED = 'BOOKING_BOOKED',
  REQUESTED = 'BOOKING_REQUESTED',
  MOVED = 'BOOKING_MOVED',
  MOVE_REQUESTED = 'BOOKING_MOVE_REQUESTED',
  CANCELLED = 'BOOKING_CANCELLED',
  /** The person came from the booking page by a one-time link. */
  LINKED = 'BOOKING_LINKED',
  /** What the salon did. */
  CONFIRMED = 'BOOKING_CONFIRMED',
  REQUEST_DECLINED = 'BOOKING_REQUEST_DECLINED',
  STAFF_BOOKED = 'BOOKING_STAFF_BOOKED',
  STAFF_MOVED = 'BOOKING_STAFF_MOVED',
  STAFF_CANCELLED = 'BOOKING_STAFF_CANCELLED',
  /** Brought back after a cancellation the client has heard of. */
  RESTORED = 'BOOKING_RESTORED',
  REMINDER = 'BOOKING_REMINDER',
  /** One group session: another person leads it, it is cancelled, a seat was freed for the guest of the waitlist. */
  SESSION_STAFF_CHANGED = 'BOOKING_SESSION_STAFF_CHANGED',
  SESSION_CANCELLED = 'BOOKING_SESSION_CANCELLED',
  WAITLIST_ENROLLED = 'BOOKING_WAITLIST_ENROLLED',
  /** A whole series of group sessions; no booking behind them. */
  SERIES_ENROLLED = 'BOOKING_SERIES_ENROLLED',
  SERIES_CHANGED = 'BOOKING_SERIES_CHANGED',
  SERIES_ENDED = 'BOOKING_SERIES_ENDED',
  SERIES_LEFT = 'BOOKING_SERIES_LEFT',
}
