import { PricedSlot } from './priced-slot.interface.js';

/** What a guest sees as the price of a visit at some time. */
export type PublicVisitPrice = Pick<
  PricedSlot,
  'price' | 'listPrice' | 'promotionId' | 'hourPrice'
>;
