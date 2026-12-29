/** Why the step is not the one the person expects. */
export enum BookingDraftNotice {
  /** The time was taken meanwhile. */
  TAKEN = 'TAKEN',
  /** Another service, length or master does not fit the chosen time. */
  NO_FIT = 'NO_FIT',
  /** The typed time is not one of the free ones. */
  NOT_FREE = 'NOT_FREE',
  /** The chosen time has passed. */
  PAST = 'PAST',
  /** Nothing was booked: the total is another one now. */
  PRICE = 'PRICE',
  /** Nothing was booked: another master is free now. */
  STAFF = 'STAFF',
  /** The visit does not fit the free window it was started from: the whole day is shown. */
  TOO_LONG = 'TOO_LONG',
  NOT_UNDERSTOOD = 'NOT_UNDERSTOOD',
  /** The name, the digits or the title find nobody and nothing. */
  NOT_FOUND = 'NOT_FOUND',
  CLIENT_GONE = 'CLIENT_GONE',
  SERVICE_GONE = 'SERVICE_GONE',
  STAFF_GONE = 'STAFF_GONE',
  /** The service is not booked for this length any more. */
  DURATION_GONE = 'DURATION_GONE',
}
