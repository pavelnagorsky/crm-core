import { PricingSnapshot } from '../engine/interfaces/pricing-snapshot.interface.js';
import { PriceBook } from '../engine/price-book.js';

/** The snapshot of a pricing session and the price book compiled from it once. */
export interface LoadedPriceBook {
  snapshot: PricingSnapshot;
  book: PriceBook;
}
