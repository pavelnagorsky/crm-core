import { ProductUnit } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** A product of an operation that fell to or below its minimum; quantities at the inventory scale. */
export interface StockFellProduct {
  productId: string;
  name: string;
  unit: ProductUnit;
  quantityOnHand: string;
  reorderLevel: string;
}

/**
 * One stock operation (document post or void, sale) took products of a location to or below
 * their minimum. Published only for a crossing: `before > minimum && after <= minimum`.
 */
export const StockFell = defineDomainEvent<{
  products: StockFellProduct[];
}>('inventory.stock-fell');
