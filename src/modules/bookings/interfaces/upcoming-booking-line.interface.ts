/** A line of an upcoming visit, with the names it was booked under. */
export interface UpcomingBookingLine {
  bookingId: string;
  staffId: string;
  staffName: string;
  startAt: Date;
  endAt: Date;
  clientFirstName: string;
  clientLastName: string;
}
