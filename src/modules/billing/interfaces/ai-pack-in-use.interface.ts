import { AiPackWithPrices } from './ai-pack-with-prices.interface.js';

/** A pack for the admin. */
export interface AiPackInUse extends AiPackWithPrices {
  /** Businesses with an unfinished month of this size. */
  activeCount: number;
}
