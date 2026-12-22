/** Calendar days in the location time zone: `from` inclusive, `toExclusive` exclusive (YYYY-MM-DD). */
export interface ResolvedPeriod {
  from: string;
  toExclusive: string;
  /** The period reaches today or later: the last day is not over yet. */
  unfinished: boolean;
  /** Future days were cut off. */
  cut: boolean;
}
