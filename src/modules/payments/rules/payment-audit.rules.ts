import { Payment } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentAuditPart } from '../../audit/interfaces/payment-audit-part.interface.js';
import { PaymentAuditPayload } from '../../audit/interfaces/payment-audit-payload.interface.js';
import { PaymentChange } from '../interfaces/payment-change.interface.js';
import { orderedPaymentParts } from './payment-parts-order.rules.js';

function auditParts(
  payments: readonly Pick<Payment, 'method' | 'amount' | 'accountId'>[],
  certificateCodes: ReadonlyMap<string, string>,
): PaymentAuditPart[] {
  return orderedPaymentParts(payments, certificateCodes).map((payment) => ({
    method: payment.method,
    amount: MoneyUtils.format(payment.amount),
    accountId: payment.accountId ?? null,
    certificateCode: payment.accountId
      ? (certificateCodes.get(payment.accountId) ?? null)
      : null,
  }));
}

/** Order history payload of a journal write: amounts as 2dp strings, dates in ISO. */
export function paymentAuditPayload(
  change: PaymentChange,
  bookingId: string | null,
): PaymentAuditPayload {
  const { operation, previous, certificateCodes } = change;
  return {
    operationId: operation.id,
    operationType: operation.type,
    bookingId,
    parts: auditParts(operation.payments, certificateCodes),
    occurredAt: operation.payments[0]?.occurredAt.toISOString() ?? null,
    amountDue: change.amountDue ? MoneyUtils.format(change.amountDue) : null,
    currency: change.currency,
    reason: change.reason,
    orderReturnId: operation.orderReturnId,
    previousOperationId: previous?.id ?? null,
    previousParts: previous
      ? auditParts(previous.payments, certificateCodes)
      : null,
  };
}
