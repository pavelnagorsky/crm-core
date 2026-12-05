import { OrderWithItems } from './order-with-items.interface.js';

export interface OrderTransition {
  order: OrderWithItems;
  changed: boolean;
  /** Payment recorded in the same keyed operation; a retry returns the same id. */
  paymentOperationId?: string | null;
  /** Confirmed lines whose total at confirmation differs from the draft. */
  repricedItemIds?: string[];
}
