import { OrderOperationRef } from './order-operation-ref.interface.js';

/** What a keyed order operation did: its response and the ids a retry rebuilds it from. */
export interface OrderOperationOutcome<T> {
  value: T;
  /** The order the operation wrote. */
  orderId: string;
  ref: OrderOperationRef;
}
