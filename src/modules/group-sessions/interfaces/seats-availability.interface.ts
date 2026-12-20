export interface SeatsAvailability {
  /** Seats without a booking; never below 0 when the session is overbooked. */
  free: number;
  /** Free seats that belong to the waitlist. */
  heldForWaitlist: number;
  /** Seats an ordinary booking may take. */
  seatsLeft: number;
}
