import { Prisma } from '@prisma/client';

export interface RefundCommand {
  /** Ours, a uuid. The same one never returns the money twice. */
  operationId: string;
  paymentUid: string;
  amount: Prisma.Decimal;
  currency: string;
  reason: string;
}
