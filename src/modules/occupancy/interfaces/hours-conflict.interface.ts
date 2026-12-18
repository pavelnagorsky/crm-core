/** A visit that new hours would leave outside the working time of its performer. */
export interface HoursConflict {
  bookingId: string;
  /** YYYY-MM-DD, the location day of the line. */
  date: string;
  /** «HH:mm» of the line on that day. */
  start: string;
  end: string;
  performerName: string;
  clientName: string;
}
