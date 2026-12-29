/** What asking a provider about an operation has shown. */
export enum SettlementResult {
  /** Money came: it is applied, or an administrator decides about it. */
  PAID = 'PAID',
  /** Closed without money. */
  UNPAID = 'UNPAID',
  /** Somebody may still pay, or the money is moving. */
  WAITING = 'WAITING',
  /** The provider did not answer, so nothing is known. */
  SILENT = 'SILENT',
}
