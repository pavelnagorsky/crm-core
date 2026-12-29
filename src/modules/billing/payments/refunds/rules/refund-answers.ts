import { HttpStatus } from '@nestjs/common';
import { PaymentRefund, SubscriptionPayment } from '@prisma/client';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCodeEntry } from '../../../../../shared/interfaces/error-code-entry.interface.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';

export const conflict = (code: ErrorCodeEntry) =>
  new AppException(code, HttpStatus.CONFLICT);

/** Answer to a repeated request: the same refund, unless the key belongs to another payment. */
export function sameOrThrow(
  refund: PaymentRefund,
  paymentId: SubscriptionPayment['id'],
): PaymentRefund {
  if (refund.paymentId !== paymentId)
    throw conflict(ErrorCode.PAYMENT_IDEMPOTENCY_CONFLICT);
  return refund;
}
