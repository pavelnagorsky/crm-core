/** The four cards of the «Бонусы» tab; whole bonuses. */
export interface BonusSummary {
  outstanding: { amount: number; clients: number };
  earned: number;
  spent: { amount: number; payments: number };
  expired: { amount: number; clients: number };
}
