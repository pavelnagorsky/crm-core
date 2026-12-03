/** Which staff email it is: the event and who caused it. */
export enum StaffBookingEvent {
  /** A client booked online, already confirmed. */
  CREATED_ONLINE = 'CREATED_ONLINE',
  /** A client booked online, waiting for staff to confirm. */
  REQUESTED = 'REQUESTED',
  RESCHEDULED_BY_CLIENT = 'RESCHEDULED_BY_CLIENT',
  CANCELLED_BY_CLIENT = 'CANCELLED_BY_CLIENT',
  CONFIRMED_BY_CLIENT = 'CONFIRMED_BY_CLIENT',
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
