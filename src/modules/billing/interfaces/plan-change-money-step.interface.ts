/** A change of the plan, with the end of the paid period on both sides of it. */
export interface PlanChangeMoneyStep {
  at: Date;
  paidUntilBefore: Date | null;
  paidUntilAfter: Date | null;
}
