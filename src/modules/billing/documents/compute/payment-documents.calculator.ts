import {
  PaymentDocumentKind,
  PaymentRefund,
  PaymentRefundState,
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { PaymentMoneyCalculator } from '../../compute/payment-money.calculator.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PaymentDocumentRef } from '../interfaces/payment-document-ref.interface.js';
import { PaymentTerm } from '../interfaces/payment-term.interface.js';

/** Which documents a payment has a right to today. */
export class PaymentDocumentsCalculator {
  private constructor() {}

  static list(payment: PaymentWithMoney, now: Date): PaymentDocumentRef[] {
    const number = PaymentReference.format(payment.number);
    const documents: PaymentDocumentRef[] = [];
    if (PaymentDocumentsCalculator.isSold(payment)) {
      documents.push({
        kind: PaymentDocumentKind.CONFIRMATION,
        subjectId: payment.id,
        number,
        issuedAt: payment.paidAt!,
      });
      const term = PaymentDocumentsCalculator.term(payment);
      if (
        term &&
        term.endsAt <= now &&
        !PaymentMoneyCalculator.isRefunding(payment) &&
        PaymentMoneyCalculator.returned(payment).lt(payment.amount)
      )
        documents.push({
          kind: PaymentDocumentKind.ACT,
          subjectId: payment.id,
          number: `${number}-А`,
          issuedAt: term.endsAt,
        });
    }
    PaymentDocumentsCalculator.finishedRefunds(payment).forEach(
      ({ id, finishedAt }, index) =>
        documents.push({
          kind: PaymentDocumentKind.REFUND,
          subjectId: id,
          number: `${number}-В${index + 1}`,
          issuedAt: finishedAt!,
        }),
    );
    for (const { id, receiptUrl, occurredAt } of payment.transactions)
      if (receiptUrl)
        documents.push({
          kind: PaymentDocumentKind.RECEIPT,
          subjectId: id,
          number,
          issuedAt: occurredAt,
        });
    return documents;
  }

  /** What the money has bought as it is now: a refund or a new plan may have moved it. null: it has no term. */
  static term({
    purpose,
    periodStart,
    periodEnd,
    periods,
    addonPeriods,
  }: PaymentWithMoney): PaymentTerm | null {
    if (purpose === SubscriptionPaymentPurpose.OTHER) return null;
    const bought = [...periods, ...addonPeriods];
    if (bought.length)
      return {
        startsAt: new Date(
          Math.min(...bought.map(({ startsAt }) => startsAt.getTime())),
        ),
        endsAt: new Date(
          Math.max(...bought.map(({ endsAt }) => endsAt.getTime())),
        ),
      };
    return periodStart && periodEnd
      ? { startsAt: periodStart, endsAt: periodEnd }
      : null;
  }

  private static isSold({ status, source }: PaymentWithMoney): boolean {
    return (
      status === SubscriptionPaymentStatus.PAID && source !== PaymentSource.GIFT
    );
  }

  private static finishedRefunds({
    refunds,
  }: PaymentWithMoney): PaymentRefund[] {
    return refunds.filter(
      ({ state }) => state === PaymentRefundState.SUCCEEDED,
    );
  }
}
