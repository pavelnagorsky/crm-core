/** Where a line of a visit lies: its dense stage and its interval. */
export interface StageInterval {
  stage: number;
  startAt: Date;
  endAt: Date;
}
