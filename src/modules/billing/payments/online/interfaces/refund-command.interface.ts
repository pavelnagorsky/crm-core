import { Prisma } from '@prisma/client';

export interface RefundCommand {
  /** Ours, a uuid. The same one never returns the money twice. */
  operationId: string;
  paymentUid: string;
  amount: Prisma.Decimal;
  currency: string;
  reason: string;
  /** Sent before with no known end: then a refusal of the request says nothing about the first try, it is UNKNOWN. */
  isRepeat: boolean;
}
