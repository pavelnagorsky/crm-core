/**
 * The time a performer works on a date (docs/resources-rental-tech.md, 4.2): a person's own shift, a resource's own
 * shift or the location hours. Every reader of shifts reads this, never `StaffShift` itself.
 */
export interface WorkShift {
  staffId: string;
  /** YYYY-MM-DD, the working day of the location. */
  date: string;
  /** Minutes from midnight of `date`. */
  startMinute: number;
  /** Minutes from midnight of `date`; up to 1440 today, past it after the night hours stage. */
  endMinute: number;
}
