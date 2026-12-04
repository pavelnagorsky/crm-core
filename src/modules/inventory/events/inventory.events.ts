import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { StockFellProduct } from '../interfaces/stock-fell-product.interface.js';

/**
 * One stock operation (document post or void, sale) took products of a location to or below
 * their minimum. Published only for a crossing: `before > minimum && after <= minimum`.
 */
export const StockFell = defineDomainEvent<{
  products: StockFellProduct[];
}>('inventory.stock-fell');
