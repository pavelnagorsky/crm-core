/** When a person wants to come. */
export interface FreeTimeWish {
  /** The first day to look at, YYYY-MM-DD; missing: today. */
  from?: string;
  /** Only this day. */
  only?: boolean;
  /** Minutes from midnight. */
  after?: number;
  before?: number;
  /** The nearest times to this one, minutes from midnight. */
  near?: number;
  /** «Ещё время»: every time of the day, not a few of them. */
  whole?: boolean;
}
