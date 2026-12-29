/** What an administrator can do about money nobody has put in order. */
export enum MoneyAction {
  REFUND = 'REFUND',
  /** Gives what it was for after all. */
  APPLY = 'APPLY',
  /** Puts the access in order after the money has gone back. */
  RECORD = 'RECORD',
  /** Leaves everything as it is. */
  CLOSE = 'CLOSE',
}
