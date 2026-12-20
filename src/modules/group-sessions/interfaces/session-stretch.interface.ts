/** A stretch of time to look for sessions in: of one staff member, or of the whole location (null). */
export interface SessionStretch {
  staffId: string | null;
  startAt: Date;
  endAt: Date;
}
