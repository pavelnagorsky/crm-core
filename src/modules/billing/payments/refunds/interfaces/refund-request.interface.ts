import {
  PaymentRefundAccess,
  PaymentRefundReason,
  Prisma,
} from '@prisma/client';

/** «Вернуть деньги», as an administrator has confirmed it. */
export interface RefundRequest {
  idempotencyKey: string;
  reason: PaymentRefundReason;
  /** `yyyy-MM-dd`: the day of the letter. */
  requestedOn: string;
  access: PaymentRefundAccess;
  amount: Prisma.Decimal;
  comment: string | null;
  /** The document of a refund made by hand. */
  reference: string | null;
  /** What was shown: the amount by the rule and the end of the access. */
  shown: { amount: Prisma.Decimal; endsAfter: Date | null };
}
