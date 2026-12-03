import { Prisma } from '@prisma/client';

/** Sums over active journal records. Refunds are subtracted. */
export interface PaymentTotals {
  /** Cash, card and certificates. */
  paidAmount: Prisma.Decimal;
  cashAmount: Prisma.Decimal;
  cardAmount: Prisma.Decimal;
  certificateAmount: Prisma.Decimal;
  refundedAmount: Prisma.Decimal;
  hasRecords: boolean;
}
