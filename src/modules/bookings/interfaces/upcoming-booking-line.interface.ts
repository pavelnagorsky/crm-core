/** A line of an upcoming visit, with the names it was booked under. */
export interface UpcomingBookingLine {
  bookingId: string;
  staffId: string;
  staffName: string;
  startAt: Date;
  endAt: Date;
  /** Minutes of the service itself, without the cleanup after it. */
  serviceDuration: number;
  clientFirstName: string;
  clientLastName: string;
}
