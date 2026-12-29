/** Which staff email it is: the event and who caused it. */
export enum StaffBookingEvent {
  /** A client booked online, already confirmed. */
  CREATED_ONLINE = 'CREATED_ONLINE',
  /** A client booked online, waiting for staff to confirm. */
  REQUESTED = 'REQUESTED',
  /** The same two from the Telegram bot of the business. */
  CREATED_IN_BOT = 'CREATED_IN_BOT',
  REQUESTED_IN_BOT = 'REQUESTED_IN_BOT',
  RESCHEDULED_BY_CLIENT = 'RESCHEDULED_BY_CLIENT',
  /** A client move the salon confirms again. */
  RESCHEDULED_BY_CLIENT_PENDING = 'RESCHEDULED_BY_CLIENT_PENDING',
  CANCELLED_BY_CLIENT = 'CANCELLED_BY_CLIENT',
  /** A client said in the bot that they are late. */
  CLIENT_LATE = 'CLIENT_LATE',
  /** A colleague gave the recipient a booking. */
  CREATED = 'CREATED',
  /** A colleague changed the time, duration or services. */
  CHANGED = 'CHANGED',
  CANCELLED = 'CANCELLED',
  /** A colleague moved the booking to another master. */
  UNASSIGNED = 'UNASSIGNED',
  REVIEW = 'REVIEW',
  SMS_FAILED = 'SMS_FAILED',
}
