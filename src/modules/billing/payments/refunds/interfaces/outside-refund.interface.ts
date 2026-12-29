import { PaymentRefundAccess, Prisma } from '@prisma/client';

/** Money that has gone back past us: only the access is left to put in order. */
export interface OutsideRefund {
  idempotencyKey: string;
  amount: Prisma.Decimal;
  /** `yyyy-MM-dd` */
  refundedOn: string;
  reference: string | null;
  access: PaymentRefundAccess;
  comment: string | null;
}
