/**
 * Visit facts of one client across the active locations of the brand, for the client activity
 * read model. Days are calendar days of the location of the last visit.
 */
export interface ClientActivitySnapshot {
  /** Completed visits that are not deleted. */
  visitsCount: number;
  firstVisitAt: Date | null;
  lastVisitAt: Date | null;
  /** `YYYY-MM-DD`. */
  firstVisitDay: string | null;
  /** `YYYY-MM-DD`. */
  lastVisitDay: string | null;
  lastVisitLocationId: string | null;
  /** The master of the first service of the last visit. */
  lastStaffId: string | null;
  lastStaffName: string | null;
  /** The master with the most completed visits; on a tie the one seen later. */
  favouriteStaffId: string | null;
  /** The nearest PENDING or CONFIRMED booking that starts after now. */
  nextBookingAt: Date | null;
  nextBookingId: string | null;
  nextBookingLocationId: string | null;
}
