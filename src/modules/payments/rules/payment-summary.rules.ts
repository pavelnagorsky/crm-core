import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentStatus } from '../enums/payment-status.enum.js';
import { OrderPaymentTotals } from '../interfaces/order-payment-totals.interface.js';
import { PaymentSummary } from '../interfaces/payment-summary.interface.js';
import { paymentStatusOf } from './payment-state.rules.js';

const METHOD_ORDER: readonly PaymentMethod[] = [
  PaymentMethod.CERTIFICATE,
  PaymentMethod.CASH,
  PaymentMethod.CARD,
];

/** Statuses where money is still owed: nothing recorded in a tracked order, or less than due. */
const UNPAID_STATUSES: readonly PaymentStatus[] = [
  PaymentStatus.NOT_SPECIFIED,
  PaymentStatus.UNDERPAID,
];

/**
 * Payment of a visit or a sale by the amount due and the active journal. The status is the
 * one of the booking and sale cards; the debt is `due - paid` where it is owed.
 */
export function paymentSummary(
  amountDue: Prisma.Decimal,
  totals: OrderPaymentTotals | null | undefined,
  tracked: boolean,
): PaymentSummary {
  const status = paymentStatusOf(amountDue, totals, tracked);
  const paid = totals?.paidAmount ?? MoneyUtils.decimal(0);
  const used = new Set(
    (totals?.payment?.payments ?? []).map((record) => record.method),
  );
  return {
    status,
    methods: METHOD_ORDER.filter((method) => used.has(method)),
    unpaid: UNPAID_STATUSES.includes(status)
      ? Prisma.Decimal.max(0, amountDue.minus(paid))
      : MoneyUtils.decimal(0),
  };
}
