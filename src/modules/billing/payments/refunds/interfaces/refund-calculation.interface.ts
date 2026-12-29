import { Prisma } from '@prisma/client';
import { RefundLine } from './refund-line.interface.js';

/** What a payment gives back by the rule. */
export interface RefundCalculation {
  paid: Prisma.Decimal;
  lines: RefundLine[];
  refunded: Prisma.Decimal;
  amount: Prisma.Decimal;
}
