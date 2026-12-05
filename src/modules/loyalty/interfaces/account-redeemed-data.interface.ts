/** Data of the event a REDEEM publishes. */
export interface AccountRedeemedData {
  accountId: string;
  /** What this payment took, decimal with two digits: `15.00`. */
  amount: string;
  paymentOperationId: string;
}
