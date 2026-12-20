/** Who waits for seats of a session. */
export interface SessionWaiting {
  /** Guests in line. */
  entries: number;
  /** Seats they ask for together. */
  seats: number;
}
