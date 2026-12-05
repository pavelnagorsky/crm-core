/** An early end of a freeze: its new end and days, and how far the last day moves back (0 or negative). */
export interface AbonementFreezeEndPlan {
  endDate: string;
  days: number;
  shiftDays: number;
}
