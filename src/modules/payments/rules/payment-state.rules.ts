import { HttpStatus } from '@nestjs/common';
import { Payment, Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentStatus } from '../enums/payment-status.enum.js';
import { PaymentType } from '../enums/payment-type.enum.js';
import { PaymentJournalRecord } from '../interfaces/payment-journal-record.interface.js';
import { OrderPaymentTotals } from '../interfaces/order-payment-totals.interface.js';
import { PaymentTotals } from '../interfaces/payment-totals.interface.js';

/** Sums the active records: payments minus refunds, overall and by method. */
export function paymentTotals(
  records: readonly PaymentJournalRecord[],
): PaymentTotals {
  let cash = MoneyUtils.decimal(0);
  let card = MoneyUtils.decimal(0);
  let certificate = MoneyUtils.decimal(0);
  let refunded = MoneyUtils.decimal(0);
  let hasRecords = false;
  for (const record of records) {
    if (record.voidedAt) continue;
    hasRecords = true;
    const signed = signedAmount(record);
    if (record.type === PaymentType.REFUND)
      refunded = refunded.minus(signed);
    if (record.method === PaymentMethod.CASH) cash = cash.plus(signed);
    else if (record.method === PaymentMethod.CARD) card = card.plus(signed);
    else certificate = certificate.plus(signed);
  }
  return {
    paidAmount: cash.plus(card).plus(certificate),
    cashAmount: cash,
    cardAmount: card,
    certificateAmount: certificate,
    refundedAmount: refunded,
    hasRecords,
  };
}

/** A payment record counts plus, a refund minus. */
function signedAmount(
  record: Pick<PaymentJournalRecord, 'type' | 'amount'>,
): Prisma.Decimal {
  const amount = MoneyUtils.decimal(record.amount);
  return record.type === PaymentType.REFUND ? amount.neg() : amount;
}

/** What one certificate brought to the order, net of its refunds (active records). */
export function certificateNetAmount(
  records: readonly PaymentJournalRecord[],
  accountId: string,
): Prisma.Decimal {
  return records.reduce(
    (sum, record) =>
      !record.voidedAt &&
      record.method === PaymentMethod.CERTIFICATE &&
      record.accountId === accountId
        ? sum.plus(signedAmount(record))
        : sum,
    MoneyUtils.decimal(0),
  );
}

/**
 * The most that can go back by one method: what that method brought in net of its refunds
 * (for CERTIFICATE: that certificate, `accountId`), and never more than the paid amount
 * overall. Not below 0. A card payment is not given back in cash.
 */
export function refundLimit(
  records: readonly PaymentJournalRecord[],
  method: PaymentMethod,
  accountId: string | null = null,
): Prisma.Decimal {
  const totals = paymentTotals(records);
  const byMethod =
    method === PaymentMethod.CASH
      ? totals.cashAmount
      : method === PaymentMethod.CARD
        ? totals.cardAmount
        : accountId
          ? certificateNetAmount(records, accountId)
          : MoneyUtils.decimal(0);
  return Prisma.Decimal.max(0, Prisma.Decimal.min(byMethod, totals.paidAmount));
}

/**
 * Derived payment state. Nothing about it is stored or changed automatically. `tracked`
 * (payment tracking of the location covers the visit or sale) only tells a missing payment
 * apart: NOT_SPECIFIED when tracked, NOT_TRACKED otherwise. Without tracking, certificate
 * records alone make no payment state either (docs/loyalty-stage1-api.md, «Учёт оплат
 * выключен»): with no cash or card the state stays NOT_TRACKED (NOT_REQUIRED when nothing is
 * due). Other records are shown as they are.
 */
export function paymentStatus(
  amountDue: Prisma.Decimal,
  totals: Pick<
    PaymentTotals,
    'paidAmount' | 'cashAmount' | 'cardAmount' | 'hasRecords'
  >,
  tracked: boolean,
): PaymentStatus {
  const certificatesOnly =
    !tracked && totals.cashAmount.isZero() && totals.cardAmount.isZero();
  if (!totals.hasRecords || certificatesOnly) {
    if (amountDue.lte(0)) return PaymentStatus.NOT_REQUIRED;
    return tracked ? PaymentStatus.NOT_SPECIFIED : PaymentStatus.NOT_TRACKED;
  }
  const comparison = totals.paidAmount.comparedTo(amountDue);
  if (comparison === 0) return PaymentStatus.PAID;
  return comparison < 0 ? PaymentStatus.UNDERPAID : PaymentStatus.OVERPAID;
}

/** Payment status of an order by its journal totals; no totals: nothing recorded. */
export function paymentStatusOf(
  amountDue: Prisma.Decimal,
  totals:
    | Pick<
        OrderPaymentTotals,
        'paidAmount' | 'cashAmount' | 'cardAmount' | 'hasRecords'
      >
    | null
    | undefined,
  tracked: boolean,
): PaymentStatus {
  const zero = MoneyUtils.decimal(0);
  return paymentStatus(
    amountDue,
    {
      paidAmount: totals?.paidAmount ?? zero,
      cashAmount: totals?.cashAmount ?? zero,
      cardAmount: totals?.cardAmount ?? zero,
      hasRecords: totals?.hasRecords ?? false,
    },
    tracked,
  );
}

/**
 * 409 PAYMENT_REFUND_EXCEEDS_PAID with `{ paidAmount, method }` (plus `accountId` for a
 * certificate) for a refund that is not positive or exceeds what its method can give back
 * (`refundLimit`).
 */
export function assertRefundWithinLimit(
  amount: Prisma.Decimal,
  limit: Prisma.Decimal,
  method: PaymentMethod,
  accountId: string | null = null,
): void {
  if (amount.lte(0) || amount.gt(limit))
    throw new AppException(
      ErrorCode.PAYMENT_REFUND_EXCEEDS_PAID,
      HttpStatus.CONFLICT,
      {
        paidAmount: MoneyUtils.format(limit),
        method,
        ...(accountId && { accountId }),
      },
    );
}

/** 400 VALIDATION_ERROR `accountId`: a CERTIFICATE refund names its certificate, others none. */
export function assertRefundAccount(
  method: PaymentMethod,
  accountId: string | null | undefined,
): void {
  if ((method === PaymentMethod.CERTIFICATE) !== Boolean(accountId))
    throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, {
      field: 'accountId',
    });
}

/** The operation of the active payment among the active records; null when there is none. */
export function activePaymentOperationId(
  records: readonly Pick<Payment, 'type' | 'operationId'>[],
): string | null {
  return (
    records.find((record) => record.type === PaymentType.PAYMENT)
      ?.operationId ?? null
  );
}
