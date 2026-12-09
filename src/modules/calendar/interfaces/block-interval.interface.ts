/** A stretch of time a block takes: of one staff member, or of the whole location (null). */
export interface BlockInterval {
  staffId: string | null;
  startAt: Date;
  endAt: Date;
}
