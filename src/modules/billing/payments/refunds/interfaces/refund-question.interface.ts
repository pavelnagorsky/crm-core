import { PaymentRefundReason, Prisma } from '@prisma/client';

export interface RefundQuestion {
  reason: PaymentRefundReason;
  /** Midnight of the day of the letter: a month that has begun by then stays paid. */
  letterAt: Date;
  /** Returned before, by us or past us. */
  refunded: Prisma.Decimal;
  now: Date;
}
