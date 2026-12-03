import { createHash } from 'node:crypto';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentIntentInput } from '../interfaces/payment-intent-input.interface.js';
import { RefundIntentInput } from '../interfaces/refund-intent-input.interface.js';

/**
 * The payment intent as it enters a request hash. The amount due is not part of it: the same
 * request against a changed price is still a retry of the same action. The expectations of a
 * one-click payment are: another shown amount is another action. Certificates are sorted by
 * account.
 */
export function paymentIntent(details: PaymentIntentInput | null | undefined) {
  if (!details) return null;
  const certificates = (details.certificates ?? [])
    .map((part) => ({
      accountId: part.accountId,
      amount: MoneyUtils.format(part.amount),
    }))
    .sort((left, right) => left.accountId.localeCompare(right.accountId));
  return {
    method: details.method ?? null,
    cashAmount: amountOrNull(details.cashAmount),
    cardAmount: amountOrNull(details.cardAmount),
    occurredAt: details.occurredAt ?? null,
    expectedAmount: amountOrNull(details.expectedAmount),
    expectNoPayment: details.expectNoPayment === true ? true : null,
    // Only when present, so payments without certificates keep their earlier hash.
    ...(certificates.length > 0 && { certificates }),
  };
}

/**
 * Hash of a payment of a booking or an order, with the product items it confirms and the
 * product total the caller saw for them.
 */
export function paymentRequestHash(
  target: { bookingId: string } | { orderId: string },
  details: PaymentIntentInput,
  confirmProductItemIds: readonly string[] = [],
  expectedProductTotal: string | null = null,
): string {
  return sha256({
    type: 'PAYMENT',
    target,
    payment: paymentIntent(details),
    confirmProductItemIds: [...confirmProductItemIds].sort(),
    ...(expectedProductTotal !== null && {
      expectedProductTotal: MoneyUtils.format(expectedProductTotal),
    }),
  });
}

export function refundRequestHash(
  orderId: string,
  details: RefundIntentInput,
): string {
  return sha256({
    type: 'REFUND',
    orderId,
    method: details.method,
    // Only when present, so cash and card refunds keep their earlier hash.
    ...(details.accountId && { accountId: details.accountId }),
    amount: MoneyUtils.format(details.amount),
    occurredAt: details.occurredAt ?? null,
    reason: details.reason?.trim() || null,
  });
}

function amountOrNull(value: string | null | undefined): string | null {
  return value == null ? null : MoneyUtils.format(value);
}

function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
