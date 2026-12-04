/** What a payment event carries: the order and the journal operation of the change. */
export interface PaymentEventData {
  orderId: string;
  operationId: string;
}
