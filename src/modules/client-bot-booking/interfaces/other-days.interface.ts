/** Free days around the shown one, YYYY-MM-DD. */
export interface OtherDays {
  /** Null: nothing is free before. */
  earlier: string | null;
  /** The nearest ones after it. */
  next: string[];
  /** The first one a week from it, past `next`. */
  later: string | null;
}
