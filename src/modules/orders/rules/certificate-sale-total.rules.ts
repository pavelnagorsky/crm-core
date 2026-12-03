import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/**
 * A sale of certificates only: its total is their nominals. 409 PRICE_CHANGED with
 * `{ expectedTotal, total, products: [], promoCode: null }` when the caller saw another total.
 */
export function assertCertificatesOnlyTotal(
  expectedTotal: Prisma.Decimal,
  certificatesTotal: Prisma.Decimal,
): void {
  if (!certificatesTotal.equals(expectedTotal))
    throw new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT, {
      expectedTotal: MoneyUtils.format(expectedTotal),
      total: MoneyUtils.format(certificatesTotal),
      products: [],
      promoCode: null,
    });
}

/**
 * PRICE_CHANGED of the products of a sale, with the totals of the whole sale: the
 * certificates are added back to `expectedTotal` and `total`. Other errors pass as they are.
 */
export function withCertificatesInPriceChange(
  error: unknown,
  certificatesTotal: Prisma.Decimal,
): unknown {
  if (
    certificatesTotal.isZero() ||
    !(error instanceof AppException) ||
    error.errorCode !== ErrorCode.PRICE_CHANGED.code
  )
    return error;
  const payload = error.payload as { expectedTotal: string; total: string };
  return new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT, {
    ...payload,
    expectedTotal: MoneyUtils.format(
      MoneyUtils.decimal(payload.expectedTotal).plus(certificatesTotal),
    ),
    total: MoneyUtils.format(
      MoneyUtils.decimal(payload.total).plus(certificatesTotal),
    ),
  });
}
