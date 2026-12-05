/**
 * Ids of what a keyed order operation created, stored in `OrderOperation.resultRef`: a retry
 * builds the same response from them.
 */
export interface OrderOperationRef {
  /** The payment or refund recorded by the operation; null when it recorded none. */
  paymentOperationId?: string | null;
  /** The return a RETURN operation posted. */
  orderReturnId?: string;
}
