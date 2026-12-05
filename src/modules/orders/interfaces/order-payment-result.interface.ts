/** Outcome of a payment or a refund through the order endpoints. */
export interface OrderPaymentResult {
  /** The recorded operation; a retry returns the same one. */
  operationId: string;
}
