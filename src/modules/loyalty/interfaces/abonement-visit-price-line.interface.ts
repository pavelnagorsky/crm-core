import { Prisma } from '@prisma/client';

/** A composition line for the visit price split: its visits and the regular price of one visit. */
export interface AbonementVisitPriceLine {
  visits: number;
  /** Base price of the first service of the line at the sale location (docs/loyalty-stage3-api.md, «Цена визита»). */
  regularPrice: Prisma.Decimal;
}
