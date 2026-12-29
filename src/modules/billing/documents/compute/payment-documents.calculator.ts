import {
  PaymentDocumentKind,
  PaymentRefundAccess,
  PaymentRefundState,
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
  TransactionDecision,
} from '@prisma/client';
import { PaymentMoneyCalculator } from '../../compute/payment-money.calculator.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PaymentDocumentRef } from '../interfaces/payment-document-ref.interface.js';
import { PaymentTerm } from '../interfaces/payment-term.interface.js';

/** Which documents a payment has today: the ones it has a right to and an act made before the money went back. */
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
      const made = payment.documents.find(
        ({ kind }) => kind === PaymentDocumentKind.ACT,
      );
      if (
        made ||
        (term &&
          term.endsAt <= now &&
          !PaymentMoneyCalculator.isRefunding(payment) &&
          PaymentMoneyCalculator.returned(payment).lt(payment.amount))
      )
        documents.push({
          kind: PaymentDocumentKind.ACT,
          subjectId: payment.id,
          number: `${number}-А`,
          issuedAt: term?.endsAt ?? made!.createdAt,
        });
    }
    const trial = PaymentDocumentsCalculator.trialMoney(payment);
    // The place among all of them: one that is finished later never takes the number of another.
    payment.refunds.forEach(
      ({ id, state, transactionId, finishedAt }, index) => {
        if (
          state === PaymentRefundState.SUCCEEDED &&
          !(transactionId && trial.has(transactionId))
        )
          documents.push({
            kind: PaymentDocumentKind.REFUND,
            subjectId: id,
            number: `${number}-В${index + 1}`,
            issuedAt: finishedAt!,
          });
      },
    );
    for (const { id, receiptUrl, occurredAt } of payment.transactions)
      if (receiptUrl && !trial.has(id))
        documents.push({
          kind: PaymentDocumentKind.RECEIPT,
          subjectId: id,
          number,
          issuedAt: occurredAt,
        });
    return documents;
  }

  /**
   * What the money has bought as it is now: a refund or a new plan may have moved it. null: it has no term, or a refund
   * has taken away what was bought.
   */
  static term({
    purpose,
    periodStart,
    periodEnd,
    periods,
    addonPeriods,
    refunds,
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
    // Nothing of its own has always been so for a bigger pack of the months paid before.
    const isTaken = refunds.some(
      ({ state, access }) =>
        state === PaymentRefundState.SUCCEEDED &&
        access !== PaymentRefundAccess.KEEP,
    );
    return periodStart && periodEnd && !isTaken
      ? { startsAt: periodStart, endsAt: periodEnd }
      : null;
  }

  private static isSold({ status, source }: PaymentWithMoney): boolean {
    return (
      status === SubscriptionPaymentStatus.PAID && source !== PaymentSource.GIFT
    );
  }

  /** Test money that has bought nothing: there is nothing to give a paper about. */
  private static trialMoney({
    transactions,
  }: PaymentWithMoney): ReadonlySet<string> {
    const trial = transactions.filter(({ isTest }) => isTest);
    return new Set(
      trial.some(({ decision }) => decision === TransactionDecision.APPLIED)
        ? []
        : trial.map(({ id }) => id),
    );
  }
}
