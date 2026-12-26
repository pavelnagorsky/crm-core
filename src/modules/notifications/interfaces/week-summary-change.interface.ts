/** Revenue against the week before. */
export interface WeekSummaryChange {
  direction: 'MORE' | 'LESS' | 'SAME';
  /** Whole percent, 0 for SAME. */
  percent: number;
}
