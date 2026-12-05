import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AbonementRefundMethod } from '../enums/abonement-refund-method.enum.js';
import { AbonementUsedVisit } from '../interfaces/abonement-used-visit.interface.js';

const ZERO = new Prisma.Decimal(0);

/**
 * The amounts «Вернуть» offers (docs/loyalty-stage3-api.md, section 7): «по цене абонемента» -
 * the price less the money the used visits took; «по обычной цене визитов» - the price less
 * their regular prices (`listPrice` of the visit, a manual write-off at the visit price). Neither
 * below 0. Example: 450 for 10 visits at 45, 7 used at a regular 50 - 135.00 and 100.00.
 */
export function refundAmounts(
  price: Prisma.Decimal,
  used: readonly AbonementUsedVisit[],
): {
  usedVisits: number;
  byAbonementPrice: Prisma.Decimal;
  byRegularPrice: Prisma.Decimal;
  regularVisitPrice: Prisma.Decimal | null;
} {
  const usedVisits = used.reduce((sum, row) => sum + row.visits, 0);
  const value = used.reduce((sum, row) => sum.plus(row.value), ZERO);
  const regular = used.reduce(
    (sum, row) => sum.plus(row.regularPrice.times(row.visits)),
    ZERO,
  );
  return {
    usedVisits,
    byAbonementPrice: Prisma.Decimal.max(ZERO, price.minus(value)),
    byRegularPrice: Prisma.Decimal.max(ZERO, price.minus(regular)),
    regularVisitPrice:
      usedVisits > 0
        ? regular.div(usedVisits).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        : null,
  };
}

/** 409 ABONEMENT_REFUND_EXCEEDS_PRICE `{ price }`. */
export function assertRefundWithinPrice(
  amount: Prisma.Decimal,
  price: Prisma.Decimal,
): void {
  if (amount.gt(price))
    throw new AppException(
      ErrorCode.ABONEMENT_REFUND_EXCEEDS_PRICE,
      HttpStatus.CONFLICT,
      { price: MoneyUtils.format(price) },
    );
}

/**
 * 400 VALIDATION_ERROR `{ field: 'method' }`: the method is a payment mark, required where the
 * sale location tracks payments and money goes back, absent otherwise.
 */
export function assertRefundMethod(
  method: AbonementRefundMethod | null,
  moneyTracked: boolean,
  amount: Prisma.Decimal,
): void {
  if ((method != null) !== (moneyTracked && amount.gt(0)))
    throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, {
      field: 'method',
    });
}

/** Hash of a «Вернуть» request for the payment idempotency key. */
export function refundRequestHash(intent: {
  accountId: string;
  reason: string;
  amount: Prisma.Decimal;
  method: AbonementRefundMethod | null;
  occurredAt: string | null;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        type: 'ABONEMENT_REFUND',
        accountId: intent.accountId,
        reason: intent.reason.trim(),
        amount: MoneyUtils.format(intent.amount),
        method: intent.method,
        occurredAt: intent.occurredAt,
      }),
    )
    .digest('hex');
}
