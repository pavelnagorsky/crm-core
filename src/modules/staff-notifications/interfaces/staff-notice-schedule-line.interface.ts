/** A master whose schedule ends. */
export interface StaffNoticeScheduleLine {
  name: string;
  /** Location calendar day of the last shift, `YYYY-MM-DD`. */
  lastShiftDay: string;
}
