/** A stored shift as the schedule rule reads it. */
export interface ShiftRow {
  staffId: string;
  /** YYYY-MM-DD. */
  date: string;
  startMinute: number;
  endMinute: number;
}
