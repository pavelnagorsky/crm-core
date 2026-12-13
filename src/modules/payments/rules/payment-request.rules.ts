import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { CertificatePart } from '../interfaces/certificate-part.interface.js';
import { PaymentIntentInput } from '../interfaces/payment-intent-input.interface.js';
import { PaymentRequest } from '../interfaces/payment-request.interface.js';
import { paymentExpectations } from './payment-expectations.rules.js';
import { assertPaymentSplit } from './payment-parts.rules.js';

function splitInvalid(): AppException {
  return new AppException(
    ErrorCode.PAYMENT_SPLIT_INVALID,
    HttpStatus.BAD_REQUEST,
  );
}

/**
 * Certificates of a request: each account once, amounts above 0. Neither a method nor an
 * account part, or a one-click `expectedAmount` with one: 400 PAYMENT_SPLIT_INVALID.
 */
function requestCertificates(input: PaymentIntentInput): CertificatePart[] {
  const certificates = (input.certificates ?? []).map((part) => ({
    accountId: part.accountId,
    amount: MoneyUtils.decimal(part.amount),
  }));
  const ids = new Set(certificates.map((part) => part.accountId));
  if (
    ids.size !== certificates.length ||
    certificates.some((part) => part.amount.lte(0)) ||
    (input.method == null && certificates.length === 0 && input.bonus == null) ||
    (certificates.length > 0 && input.expectedAmount != null)
  )
    throw splitInvalid();
  return certificates;
}

/**
 * Bonuses of a request (docs/loyalty-stage2-api.md, section 6): whole, at least 1; with a
 * one-click `expectedAmount`: 400 PAYMENT_SPLIT_INVALID.
 */
function requestBonus(input: PaymentIntentInput): Prisma.Decimal | null {
  if (input.bonus == null) return null;
  if (!Number.isInteger(input.bonus) || input.bonus < 1 || input.expectedAmount != null)
    throw splitInvalid();
  return MoneyUtils.decimal(input.bonus);
}

/**
 * A validated payment request, before any lock: the split shape, the certificates and the
 * expectations (400 PAYMENT_SPLIT_INVALID). `occurredAt` is the explicit date already in UTC.
 */
export function paymentRequest(
  input: PaymentIntentInput,
  occurredAt: Date | null,
): PaymentRequest {
  assertPaymentSplit(input);
  const certificates = requestCertificates(input);
  return {
    method: input.method ?? null,
    cashAmount: input.cashAmount ?? null,
    cardAmount: input.cardAmount ?? null,
    certificates,
    bonus: requestBonus(input),
    occurredAt,
    ...paymentExpectations(input),
  };
}
