/** Guests over the included ones on a resource line (docs/resources-rental-tech.md, 6). Minor units. */
export interface GuestExtra {
  /** Guests in the price. */
  included: number;
  /** Guests over the included ones, at least 1. */
  over: number;
  /** The extra of all of them: per hour on an hourly line, per visit on a FIXED one. */
  amount: number;
}
