import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentTracking } from '../../../location/interfaces/payment-tracking.interface.js';
import { PaymentStatus } from '../../../payments/enums/payment-status.enum.js';
import { OrderPaymentTotals } from '../../../payments/interfaces/order-payment-totals.interface.js';
import { paymentStatusOf } from '../../../payments/rules/payment-state.rules.js';
import { isPaymentTracked } from '../../../payments/rules/payment-tracking.rules.js';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { documentDue } from './client-money-documents.rules.js';

/** States in which the amount due still has to be paid. */
const UNPAID_STATUSES: readonly PaymentStatus[] = [
  PaymentStatus.NOT_SPECIFIED,
  PaymentStatus.UNDERPAID,
];

/**
 * What is still unpaid on a document: due minus paid when the payment state is NOT_SPECIFIED
 * or UNDERPAID, as on the booking and sale cards; otherwise 0. The state comes from the
 * payment rules, so tracking, records and nothing due decide it the same way everywhere.
 */
export function unpaidAmount(
  document: ClientMoneyDocument,
  totals:
    | Pick<
        OrderPaymentTotals,
        'paidAmount' | 'cashAmount' | 'cardAmount' | 'hasRecords'
      >
    | undefined,
  tracking: PaymentTracking,
): Prisma.Decimal {
  const due = documentDue(document);
  const status = paymentStatusOf(
    due,
    totals,
    isPaymentTracked(tracking, document.at),
  );
  if (!UNPAID_STATUSES.includes(status)) return MoneyUtils.decimal(0);
  return Prisma.Decimal.max(
    0,
    due.minus(totals?.paidAmount ?? MoneyUtils.decimal(0)),
  );
}
