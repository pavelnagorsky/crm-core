/** Bonuses of a location in a period (docs/loyalty-stage2-api.md, section 13): whole bonuses. */
export interface BonusMovementHere {
  /** EARN net for the purchases of the location. */
  earned: number;
  /** Paid with bonuses at the location net of reversals and refunds; payments not reversed. */
  spent: { amount: number; payments: number };
}
