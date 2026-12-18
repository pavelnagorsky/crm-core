/** A visit line in location minutes, as the conflict rule reads it. */
export interface HoursConflictLine {
  bookingId: string;
  staffId: string;
  date: string;
  startMinute: number;
  /**
   * The end of the service, without the cleanup after it: a slot needs only the service to fit the working time, the
   * cleanup is cut by its end. Past 1440 when the service runs over midnight.
   */
  serviceEndMinute: number;
}
