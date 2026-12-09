export interface BookingCancellationTotals {
  byClient: number;
  bySalon: number;
  /** Cancelled less than 24 hours before the visit or after it began. */
  late: number;
}
