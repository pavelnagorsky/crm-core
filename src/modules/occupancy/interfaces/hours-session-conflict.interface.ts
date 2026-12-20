/** A group session on a day that new special hours would close. */
export interface HoursSessionConflict {
  groupSessionId: string;
  /** YYYY-MM-DD, the location day of the session. */
  date: string;
  start: string;
  end: string;
  title: string;
  staffName: string;
}
