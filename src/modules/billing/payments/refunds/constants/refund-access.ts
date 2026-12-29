import { PaymentRefundAccess, PaymentRefundReason } from '@prisma/client';

const { KEEP, MONTH_END, REMOVE } = PaymentRefundAccess;

/** What a refund does to the access. Several: an administrator chooses. */
export const REFUND_ACCESS: Record<
  PaymentRefundReason,
  readonly PaymentRefundAccess[]
> = {
  [PaymentRefundReason.REMAINDER]: [MONTH_END],
  [PaymentRefundReason.MISTAKE]: [REMOVE],
  [PaymentRefundReason.NO_ACCESS]: [REMOVE],
  [PaymentRefundReason.NOT_APPLIED]: [KEEP],
  [PaymentRefundReason.OUTSIDE]: [MONTH_END, REMOVE, KEEP],
  [PaymentRefundReason.OTHER]: [MONTH_END, REMOVE, KEEP],
};

/** The client owes nothing for the started months: everything is returned. */
export const FULL_REFUND_REASONS: readonly PaymentRefundReason[] = [
  PaymentRefundReason.MISTAKE,
  PaymentRefundReason.NO_ACCESS,
  PaymentRefundReason.NOT_APPLIED,
];
