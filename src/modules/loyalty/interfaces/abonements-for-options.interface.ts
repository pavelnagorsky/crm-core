/** How the abonements of a client and their reserve are read. */
export interface AbonementsForOptions {
  /** The booking being priced or edited: its own items hold no visits. */
  excludeBookingId?: string | null;
}
