import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentTrackingMode } from '../../location/enums/payment-tracking-mode.enum.js';
import { PaymentTracking } from '../../location/interfaces/payment-tracking.interface.js';
import { PaymentRequest } from '../interfaces/payment-request.interface.js';

/** Whether a visit (by startAt) or a sale (by occurredAt) at `at` is in payment tracking. */
export function isPaymentTracked(tracking: PaymentTracking, at: Date): boolean {
  return (
    tracking.mode === PaymentTrackingMode.MANUAL &&
    at.getTime() >= tracking.since.getTime()
  );
}

/** Whether the location marks money of payments (cash and card). */
export function isMoneyTracked(tracking: PaymentTracking): boolean {
  return tracking.mode !== PaymentTrackingMode.DISABLED;
}

/** 409 PAYMENT_TRACKING_DISABLED when the location does not track payments. */
export function assertPaymentTrackingEnabled(tracking: PaymentTracking): void {
  if (!isMoneyTracked(tracking))
    throw new AppException(
      ErrorCode.PAYMENT_TRACKING_DISABLED,
      HttpStatus.CONFLICT,
    );
}

/**
 * Payment tracking off turns off the money, not the certificates (docs/loyalty-stage1-api.md,
 * «Учёт оплат выключен»): a payment with certificates passes and writes only them; method,
 * cashAmount, cardAmount and expectedAmount are 400 PAYMENT_SPLIT_INVALID. A payment without
 * certificates: 409 PAYMENT_TRACKING_DISABLED.
 */
export function assertPaymentAllowedByTracking(
  tracking: PaymentTracking,
  request: Pick<
    PaymentRequest,
    'method' | 'cashAmount' | 'cardAmount' | 'expectedAmount' | 'certificates'
  >,
): void {
  if (isMoneyTracked(tracking)) return;
  if (request.certificates.length === 0)
    throw new AppException(
      ErrorCode.PAYMENT_TRACKING_DISABLED,
      HttpStatus.CONFLICT,
    );
  if (
    request.method != null ||
    request.cashAmount != null ||
    request.cardAmount != null ||
    request.expectedAmount != null
  )
    throw new AppException(
      ErrorCode.PAYMENT_SPLIT_INVALID,
      HttpStatus.BAD_REQUEST,
    );
}
