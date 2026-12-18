/** Mirror of Prisma PriceAdjustmentKind: the engine does not import Prisma. */
export enum PriceAdjustmentKind {
  LEVEL = 'LEVEL',
  STAFF = 'STAFF',
  SURCHARGE = 'SURCHARGE',
  PROMOTION = 'PROMOTION',
  CLIENT_DISCOUNT = 'CLIENT_DISCOUNT',
  /** Rounding of a price a rule computed (location step). */
  ROUNDING = 'ROUNDING',
  /** The whole list price paid by an abonement visit (docs/loyalty-stage3-api.md, section 5). */
  ABONEMENT = 'ABONEMENT',
  /** Guests over the included ones on a resource line (docs/resources-rental-tech.md, 6). */
  PEOPLE = 'PEOPLE',
}
