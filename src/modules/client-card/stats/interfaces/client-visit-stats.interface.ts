export interface ClientVisitStats {
  completed: number;
  cancelled: number;
  cancelledByClient: number;
  cancelledByStaff: number;
  noShows: number;
  /** Whole percent of no-shows among completed visits and no-shows; null with neither. */
  noShowPercent: number | null;
  firstAt: Date | null;
  lastAt: Date | null;
  /** Whole days between visits on average; null before two visits on different days. */
  averageIntervalDays: number | null;
}
