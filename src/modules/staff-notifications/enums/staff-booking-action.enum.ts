/** What a client did with a booking that staff hear about at once. */
export enum StaffBookingAction {
  /** Booked online, already confirmed. */
  CREATED = 'CREATED',
  /** Booked online, waiting for staff to confirm. */
  REQUESTED = 'REQUESTED',
  RESCHEDULED = 'RESCHEDULED',
  CANCELLED = 'CANCELLED',
  /** Confirmed a request by the link. */
  CONFIRMED = 'CONFIRMED',
}
