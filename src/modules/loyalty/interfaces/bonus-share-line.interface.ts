import { Prisma } from '@prisma/client';

/** A line of an order that takes a share of the bonus part of its payment. */
export interface BonusShareLine {
  /** Booking item or order item id. */
  id: string;
  /** Price after all discounts, net of returns. */
  amount: Prisma.Decimal;
  /** PRODUCT lines take a share only when bonuses pay products. */
  product: boolean;
}
