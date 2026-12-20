/** What the waitlist link shows the guest. */
export enum WaitlistGuestStatus {
  /** In line. */
  WAITING = 'WAITING',
  /** A seat freed up and the guest was booked: the link leads to the booking. */
  ENROLLED = 'ENROLLED',
  /** The guest left the line. */
  LEFT = 'LEFT',
  /** Staff took the guest off the line, or the guest could not be booked. */
  REMOVED = 'REMOVED',
  /** The session was cancelled. */
  CANCELLED = 'CANCELLED',
  /** The session started, or the line closed without a seat for the guest. */
  PAST = 'PAST',
}
