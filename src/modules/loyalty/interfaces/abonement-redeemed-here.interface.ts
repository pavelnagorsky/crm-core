import { Prisma } from '@prisma/client';

/** Visits taken from abonements at a location in a period, any abonement (docs/loyalty-stage3-api.md, section 10). */
export interface AbonementRedeemedHere {
  /** Their money: the value of the visits. */
  value: Prisma.Decimal;
  visits: number;
}
