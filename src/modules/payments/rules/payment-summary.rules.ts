import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { OrderPaymentTotals } from '../interfaces/order-payment-totals.interface.js';
import { PaymentSummary } from '../interfaces/payment-summary.interface.js';
import { paymentStatusOf } from './payment-state.rules.js';

const METHOD_ORDER: readonly PaymentMethod[] = [
  PaymentMethod.CERTIFICATE,
  PaymentMethod.BONUS,
  PaymentMethod.CASH,
  PaymentMethod.CARD,
];

/**
 * Payment marks of a visit or a sale by the amount due and the active journal. The status is
 * the one of the booking and sale cards. The visit or sale is paid for its total either way:
 * the marks only help to reconcile the cash register, a missing mark is never a debt.
 */
export function paymentSummary(
  amountDue: Prisma.Decimal,
  totals: OrderPaymentTotals | null | undefined,
  tracked: boolean,
): PaymentSummary {
  const used = new Set(
    (totals?.payment?.payments ?? []).map((record) => record.method),
  );
  return {
    status: paymentStatusOf(amountDue, totals, tracked),
    methods: METHOD_ORDER.filter((method) => used.has(method)),
    paidAmount: totals?.paidAmount ?? MoneyUtils.decimal(0),
  };
}
