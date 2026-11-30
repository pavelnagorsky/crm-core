/** Live bookings of a client in active locations by outcome, for the client card. */
export interface ClientVisitCounts {
  completed: number;
  noShows: number;
  cancelled: number;
  cancelledByClient: number;
  cancelledByStaff: number;
  /** Start of the first and of the last completed visit. */
  firstAt: Date | null;
  lastAt: Date | null;
}
