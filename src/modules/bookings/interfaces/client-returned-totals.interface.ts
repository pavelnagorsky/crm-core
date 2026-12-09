export interface ClientReturnedTotals {
  /** New clients of the window whose follow-up period has fully passed. */
  eligible: number;
  /** Of those, the ones who came again within the period. */
  returned: number;
}
