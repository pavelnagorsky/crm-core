/** Which days a series takes; calendar days of the location, YYYY-MM-DD. */
export interface SeriesRule {
  /** ISO weekdays, 1 = Monday ... 7 = Sunday. */
  weekdays: readonly number[];
  startsOn: string;
  /** The last day, inclusive; null - no end date. */
  endsOn: string | null;
}
