export interface PaymentProviderCapabilities {
  /** An owner can start a payment with it. */
  ownerInitiated: boolean;
  /** A platform admin marks the payment as paid. */
  adminConfirmable: boolean;
  webhooks: boolean;
  statusPolling: boolean;
  recurring: boolean;
}
