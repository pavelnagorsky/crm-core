/** A master whose last shift is 7 days ahead with nothing after it. */
export interface EndingSchedule {
  staffId: string;
  /** The master's user, if any: they hear about their own schedule. */
  userId: string | null;
  name: string;
  /** Location calendar day of the last shift, `YYYY-MM-DD`. */
  lastShiftDay: string;
}
