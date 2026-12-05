import { Prisma } from '@prisma/client';

/**
 * Sale columns of an account: nullable in the table (a bonus account has no sale), always set for a
 * certificate and an abonement (`LoyaltyAccount_sale_check`).
 */
export interface LoyaltySaleColumns {
  name: string;
  initialAmount: Prisma.Decimal;
  timezone: string;
  soldLocationId: string;
  orderId: string;
  orderItemId: string;
  issuedAt: Date;
}
