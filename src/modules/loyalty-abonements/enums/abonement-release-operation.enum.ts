/** The operation a release preview is for. */
export enum AbonementReleaseOperation {
  /** Bookings on the days of a freeze (`from`..`to`). */
  FREEZE = 'FREEZE',
  /** All future bookings: they stay with the previous client. */
  TRANSFER = 'TRANSFER',
  /** All future bookings. */
  REFUND = 'REFUND',
}
