/** Why the booking said no. */
export enum DraftRefusal {
  /** The time or the seats are gone. */
  TAKEN = 'TAKEN',
  /** The price is another one now. */
  PRICE = 'PRICE',
  /** Other people would do it than the card names. */
  TEAM = 'TEAM',
  /** The one asked for is not booked any more. */
  NO_PERFORMER = 'NO_PERFORMER',
  /** The service is not on sale any more. */
  NO_SERVICE = 'NO_SERVICE',
  BANNED = 'BANNED',
  CLOSED = 'CLOSED',
  LIMIT = 'LIMIT',
  ALREADY_THERE = 'ALREADY_THERE',
  CERTIFICATE = 'CERTIFICATE',
  /** The client may not change this visit any more. */
  LATE = 'LATE',
  /** Another press or the salon has changed the booking first. */
  CHANGED = 'CHANGED',
}
