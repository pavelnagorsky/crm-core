/** A visit line in location minutes, as the conflict rule reads it. */
export interface HoursConflictLine {
  bookingId: string;
  staffId: string;
  date: string;
  startMinute: number;
  /** Past 1440 when the line runs over midnight. */
  endMinute: number;
}
