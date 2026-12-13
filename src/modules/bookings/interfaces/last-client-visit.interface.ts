/** The last completed visit of a client in a brand. */
export interface LastClientVisit {
  bookingId: string;
  clientId: string;
  /** The visit day in the zone of its location, YYYY-MM-DD. */
  visitDay: string;
  /** The shortest «Напомнить о повторе» among its services; null when none has one. */
  shortestIntervalDays: number | null;
}
