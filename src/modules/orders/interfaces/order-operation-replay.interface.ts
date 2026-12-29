import { OrderOperationRef } from './order-operation-ref.interface.js';

/** Builds the response of a retry from the stored operation, in the retry's transaction. */
export type OrderOperationReplay<T> = (
  orderId: string,
  ref: OrderOperationRef,
) => Promise<T>;
