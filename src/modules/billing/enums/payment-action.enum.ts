/** What an administrator can do about a paid payment. */
export enum PaymentAction {
  REFUND = 'REFUND',
  /** The money has gone back past us and no provider will tell. */
  RECORD_REFUND = 'RECORD_REFUND',
}
