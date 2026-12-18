import { QuoteClient } from '../interfaces/quote-client.interface.js';

/** A quote without a known client: no client conditions or personal discounts hold. */
export const UNKNOWN_CLIENT: QuoteClient = {
  known: false,
  isNew: false,
  birthday: null,
  servicesDiscountBp: null,
  productsDiscountBp: null,
  servicesDiscountSource: null,
  productsDiscountSource: null,
  levelName: null,
};
