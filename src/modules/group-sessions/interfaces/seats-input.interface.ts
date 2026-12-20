export interface SeatsInput {
  /** Seats of the session. */
  seats: number;
  /** Seats of its active bookings. */
  taken: number;
  /** Seats asked for in the waitlist. */
  waiting: number;
  /** The waitlist enrolls nobody any more: free seats are open to everyone. */
  cutoffPassed: boolean;
}
