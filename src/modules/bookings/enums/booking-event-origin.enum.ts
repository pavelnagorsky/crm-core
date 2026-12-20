/**
 * What made, changed or cancelled a participant of a group session, in the booking event. The people who
 * hear of the cause itself are not told of every booking again (docs/companies-groups-tech.md, 8.3).
 */
export enum BookingEventOrigin {
  /** The session of the booking was moved, given to another staff member or cancelled. */
  SESSION = 'SESSION',
  /** The same with «this and the following»: the client gets one message about the series. */
  SERIES = 'SERIES',
  /** A permanent member joined, left or was booked for a new session of the series. */
  SERIES_MEMBER = 'SERIES_MEMBER',
  /** The system booked the first guest of the waitlist. */
  WAITLIST = 'WAITLIST',
}
