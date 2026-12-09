export interface StaffPerformanceQuery {
  /** First day of the period in the location, YYYY-MM-DD. */
  from: string;
  /** Last day of the period in the location, YYYY-MM-DD, inclusive. */
  to: string;
  staffIds?: string[];
  compare: boolean;
}
