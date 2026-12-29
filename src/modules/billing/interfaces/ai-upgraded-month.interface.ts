/** What a paid month of the AI was before a bigger pack and what the bigger one cost for it. */
export interface AiUpgradedMonth {
  id: string;
  dialogs: number;
  /** Decimal string: its part of the payment. */
  amount: string;
}
