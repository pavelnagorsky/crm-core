import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';
import { VoidIntent } from '../interfaces/certificate-void-intent.interface.js';

/** 409 CERTIFICATE_REFUND_EXCEEDS_BALANCE `{ balance }` when the refund is more than the balance. */
export function assertRefundWithinBalance(
  amount: Prisma.Decimal,
  balance: Prisma.Decimal,
): void {
  if (amount.gt(balance))
    throw new AppException(
      ErrorCode.CERTIFICATE_REFUND_EXCEEDS_BALANCE,
      HttpStatus.CONFLICT,
      { balance: MoneyUtils.format(balance) },
    );
}

/**
 * 400 VALIDATION_ERROR `{ field: 'refund.method' }`: the refund method is a payment mark, so it is
 * required where the sale location tracks payments and absent where it does not.
 */
export function assertRefundMethodByTracking(
  method: CertificateRefundMethod | null,
  moneyTracked: boolean,
): void {
  if ((method != null) !== moneyTracked)
    throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, {
      field: 'refund.method',
    });
}

export function voidRequestHash(intent: VoidIntent): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        type: 'CERTIFICATE_VOID',
        accountId: intent.accountId,
        reason: intent.reason.trim(),
        refund: intent.refund && {
          amount: MoneyUtils.format(intent.refund.amount),
          method: intent.refund.method,
          occurredAt: intent.refund.occurredAt,
        },
      }),
    )
    .digest('hex');
}
