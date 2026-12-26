/** A line of a location in a letter about several. */
export interface WeekSummaryRow {
  name: string;
  url: string;
  revenue: string;
  visits: number;
  /** Whole percent; null when nobody worked. */
  load: number | null;
}
