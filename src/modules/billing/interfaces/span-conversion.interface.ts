import { Prisma } from '@prisma/client';

/** The paid remainder becomes days of another plan. */
export interface SpanConversion {
  /** The moment the remainder is counted from. */
  from: Date;
  /** Its end on the new plan. */
  paidUntil: Date;
  /** A month of the new plan; null: it has no price of a month. */
  monthlyPrice: Prisma.Decimal | null;
  timezone: string;
}
