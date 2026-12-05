import { OrderWithItems } from './order-with-items.interface.js';

export interface OrderReturnResult {
  order: OrderWithItems;
  /** Money given back with the goods; null when nothing was due back. A retry returns the same id. */
  refundOperationId: string | null;
}
