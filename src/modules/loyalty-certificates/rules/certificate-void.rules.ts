import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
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
