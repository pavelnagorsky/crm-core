import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentInputMethod } from '../enums/payment-input-method.enum.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { CertificatePart } from '../interfaces/certificate-part.interface.js';
import { PaymentPart } from '../interfaces/payment-part.interface.js';
import { PaymentPartsPlan } from '../interfaces/payment-parts-plan.interface.js';
import { PaymentSplit } from '../interfaces/payment-split.interface.js';
import { PaymentTotals } from '../interfaces/payment-totals.interface.js';

function splitInvalid(): AppException {
  return new AppException(
    ErrorCode.PAYMENT_SPLIT_INVALID,
    HttpStatus.BAD_REQUEST,
  );
}

/**
 * MIXED takes two positive parts; CASH and CARD take none: their amount is the remainder.
 * Without a method there are no amounts either.
 */
export function assertPaymentSplit(split: PaymentSplit): void {
  const hasCash = split.cashAmount != null;
  const hasCard = split.cardAmount != null;
  const valid =
    split.method === PaymentInputMethod.MIXED
      ? hasCash &&
        hasCard &&
        MoneyUtils.decimal(split.cashAmount).gt(0) &&
        MoneyUtils.decimal(split.cardAmount).gt(0)
      : !hasCash && !hasCard;
  if (!valid) throw splitInvalid();
}

/**
 * What a payment must cover so that the order ends up paid: the amount due plus active
 * refunds. 409 PAYMENT_NOTHING_DUE when that is not positive.
 */
export function requiredPaymentAmount(
  amountDue: Prisma.Decimal,
  totals: Pick<PaymentTotals, 'refundedAmount'>,
): Prisma.Decimal {
  const requiredAmount = amountDue.plus(totals.refundedAmount);
  if (requiredAmount.lte(0))
    throw new AppException(ErrorCode.PAYMENT_NOTHING_DUE, HttpStatus.CONFLICT);
  return requiredAmount;
}

/**
 * Money records of a payment. `requiredAmount` is what the money must cover: the amount due
 * plus active refunds minus the certificates. A single method saves it as a snapshot; MIXED
 * parts must add up to it, otherwise 409 PAYMENT_AMOUNT_MISMATCH with
 * `{ amountDue, requiredAmount }`.
 */
export function resolvePaymentParts(
  split: PaymentSplit,
  requiredAmount: Prisma.Decimal,
  amountDue: Prisma.Decimal,
): PaymentPart[] {
  assertPaymentSplit(split);
  if (split.method === PaymentInputMethod.CASH)
    return [{ method: PaymentMethod.CASH, amount: requiredAmount }];
  if (split.method === PaymentInputMethod.CARD)
    return [{ method: PaymentMethod.CARD, amount: requiredAmount }];
  if (split.method !== PaymentInputMethod.MIXED) throw splitInvalid();
  const cash = MoneyUtils.decimal(split.cashAmount);
  const card = MoneyUtils.decimal(split.cardAmount);
  if (!cash.plus(card).equals(requiredAmount))
    throw new AppException(
      ErrorCode.PAYMENT_AMOUNT_MISMATCH,
      HttpStatus.CONFLICT,
      {
        amountDue: MoneyUtils.format(amountDue),
        requiredAmount: MoneyUtils.format(requiredAmount),
      },
    );
  return [
    { method: PaymentMethod.CASH, amount: cash },
    { method: PaymentMethod.CARD, amount: card },
  ];
}

/** Σ of the certificate parts. */
export function certificatesTotal(
  certificates: readonly Pick<CertificatePart, 'amount'>[],
): Prisma.Decimal {
  return certificates.reduce(
    (sum, part) => sum.plus(part.amount),
    MoneyUtils.decimal(0),
  );
}

/**
 * All records of a payment (docs/loyalty-stage1-api.md, «Ввод»; docs/loyalty-stage2-api.md,
 * section 6). The remainder is what the payment must cover minus the certificates and bonuses:
 * - below 0: 409 CERTIFICATE_AMOUNT_EXCEEDS_DUE `{ requiredAmount }` (no change from an account);
 * - 0: no method (400 PAYMENT_SPLIT_INVALID with one);
 * - above 0: a method takes it (as `resolvePaymentParts`, `requiredAmount` of a mismatch is the
 *   remainder), or, with certificates or bonuses and no method, it stays unmarked in any
 *   tracking mode.
 * Neither a method nor an account part: 400 PAYMENT_SPLIT_INVALID.
 */
export function planPaymentParts(
  request: PaymentSplit & {
    certificates: readonly CertificatePart[];
    bonus: Prisma.Decimal | null;
  },
  requiredAmount: Prisma.Decimal,
  amountDue: Prisma.Decimal,
): PaymentPartsPlan {
  const bonus = request.bonus && request.bonus.gt(0) ? request.bonus : null;
  const remainder = requiredAmount
    .minus(certificatesTotal(request.certificates))
    .minus(bonus ?? 0);
  if (remainder.lt(0))
    throw new AppException(
      ErrorCode.CERTIFICATE_AMOUNT_EXCEEDS_DUE,
      HttpStatus.CONFLICT,
      { requiredAmount: MoneyUtils.format(requiredAmount) },
    );
  const certificates = [...request.certificates];
  if (request.method == null) {
    if (certificates.length === 0 && bonus === null) throw splitInvalid();
    return { certificates, bonus, money: [] };
  }
  if (remainder.isZero()) throw splitInvalid();
  return {
    certificates,
    bonus,
    money: resolvePaymentParts(request, remainder, amountDue),
  };
}
