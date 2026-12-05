import { Prisma } from '@prisma/client';

/** What the journal rules need of an abonement counter. */
export interface AbonementCounterState {
  id: string;
  /** Visits left on the counter. */
  balance: number;
  /** Money one visit of the counter takes off the account value. */
  visitPrice: Prisma.Decimal;
}
