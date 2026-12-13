/** The bonus line of the return window (docs/loyalty-stage2-api.md, section 3, «Окно возврата»). */
export interface ReturnBonusRemoval {
  /** How much the accrual for the purchase goes down. */
  remove: number;
  /** min(remove, balance): what is taken off the account in fact; the rest was already spent. */
  removable: number;
}
