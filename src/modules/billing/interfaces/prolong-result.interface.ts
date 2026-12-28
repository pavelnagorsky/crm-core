export interface ProlongResult {
  /** The trial got longer; false: free days after the paid period. */
  isTrial: boolean;
  /** Exclusive. */
  accessEndsAt: Date;
  /** Local "YYYY-MM-DD" of the last day with access, inclusive. */
  lastAccessDate: string;
}
