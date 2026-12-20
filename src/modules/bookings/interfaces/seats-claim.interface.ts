/** Seats a booking wants in a session. */
export interface SeatsClaim {
  seats: number;
  /** Seats the booking already takes there; 0 for a new one. */
  held: number;
  /** The cabinet confirmed more people than seats. */
  allowOverbook: boolean;
  /** A guest of the waitlist: the seats kept for the line are theirs too. */
  fromWaitlist?: boolean;
}
