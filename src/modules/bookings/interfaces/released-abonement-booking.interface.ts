/** A future booking taken off an abonement. */
export interface ReleasedAbonementBooking {
  bookingId: string;
  startAt: Date;
  serviceTitle: string;
}
