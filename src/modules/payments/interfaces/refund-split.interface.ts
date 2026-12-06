import { Prisma } from '@prisma/client';
import { PaymentPart } from './payment-part.interface.js';

/**
 * How a refund goes back (`refundSplit`): certificates first, then card, then cash. `parts`
 * cover at most `refundable`, what the marks brought in net of their refunds.
 */
export interface RefundSplit {
  parts: PaymentPart[];
  refundable: Prisma.Decimal;
  /** The part of the amount no mark covers: a refund with no journal record. */
  unmarked: Prisma.Decimal;
}
