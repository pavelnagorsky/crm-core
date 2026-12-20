/** Active bookings of a group session. */
export interface SessionBookings {
  bookings: number;
  /** People in them: the seats taken. */
  seats: number;
  /** Bookings that use a visit of an abonement. */
  abonementBookings: number;
}
