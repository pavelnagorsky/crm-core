/** Where a commission row goes: its own day, or the first open day with the day it corrects. */
export interface EarningPlacement {
  earnedOn: Date;
  correctsEarnedOn: Date | null;
}
