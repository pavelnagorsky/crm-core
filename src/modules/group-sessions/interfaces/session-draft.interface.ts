/** A session to insert: its place in time, its seats and the day of the rule it takes. */
export interface SessionDraft {
  staffId: string;
  startAt: Date;
  endAt: Date;
  seats: number;
  /** YYYY-MM-DD; null for a session outside a series. */
  seriesDate: string | null;
}
