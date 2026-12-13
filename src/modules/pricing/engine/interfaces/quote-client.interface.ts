import { ClientDiscountSource } from '../enums/client-discount-source.enum.js';

/** The client of a visit or a sale as discounts see it. */
export interface QuoteClient {
  /** False: not known yet (online before the phone is entered); no client conditions hold. */
  known: boolean;
  /** No live bookings in the brand before this one; imported clients never are. */
  isNew: boolean;
  /** MM-DD, null when the birth date is not known. */
  birthday: string | null;
  /**
   * Client discount on services in basis points: the larger of the personal one and the level
   * one; null = none.
   */
  servicesDiscountBp: number | null;
  /** Client discount on products in basis points, as servicesDiscountBp; null = none. */
  productsDiscountBp: number | null;
  /** Where servicesDiscountBp comes from (PERSONAL on a tie); null without one. */
  servicesDiscountSource: ClientDiscountSource | null;
  /** Where productsDiscountBp comes from; null without one. */
  productsDiscountSource: ClientDiscountSource | null;
  /** Name of the level that gives a LEVEL discount; null otherwise. */
  levelName: string | null;
}
