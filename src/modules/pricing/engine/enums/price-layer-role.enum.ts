/** What a price layer does to a line (docs/pricing-plan.md 2.1). */
export enum PriceLayerRole {
  /** Builds the list price: staff or level price, guests, surcharges, rounding. */
  LIST = 'LIST',
  /** The one discount of a line: a promotion or the client discount. */
  DISCOUNT = 'DISCOUNT',
  /** An abonement pays the whole list price. */
  ABONEMENT = 'ABONEMENT',
}
