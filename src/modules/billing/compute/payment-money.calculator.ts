import {
  PaymentRefundState,
  PaymentSource,
  Prisma,
  ProviderTransaction,
  ProviderTransactionKind,
  SubscriptionPaymentStatus,
  TransactionDecision,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentAction } from '../enums/payment-action.enum.js';
import { PaymentWithMoney } from '../interfaces/payment-with-money.interface.js';
import { RefundableMoney } from '../payments/refunds/interfaces/refundable-money.interface.js';
import { TAKEN_BACK_KINDS } from '../rules/unresolved-money.rules.js';

/** What has come for a payment, what went back and what is left. */
export class PaymentMoneyCalculator {
  private constructor() {}

  /** The money that has bought what the payment was for; `transaction` null: it did not come through a provider. */
  static of(payment: PaymentWithMoney): RefundableMoney {
    const transaction =
      payment.transactions.find(
        ({ decision }) => decision === TransactionDecision.APPLIED,
      ) ?? null;
    return PaymentMoneyCalculator.count(payment, payment.amount, transaction);
  }

  static ofTransaction(
    payment: PaymentWithMoney,
    transaction: ProviderTransaction,
  ): RefundableMoney {
    return PaymentMoneyCalculator.count(
      payment,
      transaction.amount,
      transaction,
    );
  }

  /** What the client has got back: of a payment that has bought nothing, of everything that came for it. */
  static returned(payment: PaymentWithMoney): Prisma.Decimal {
    if (payment.status === SubscriptionPaymentStatus.PAID)
      return PaymentMoneyCalculator.of(payment).refunded;
    return payment.transactions
      .filter(({ kind }) => kind === ProviderTransactionKind.PAYMENT)
      .reduce(
        (total, row) =>
          total.plus(
            PaymentMoneyCalculator.ofTransaction(payment, row).refunded,
          ),
        MoneyUtils.decimal(null),
      );
  }

  /** The card of the money that has bought it, or of the last one that came. */
  static card({
    transactions,
  }: PaymentWithMoney): { brand: string | null; last4: string } | null {
    const paid =
      transactions.find(
        ({ decision }) => decision === TransactionDecision.APPLIED,
      ) ??
      transactions.findLast(
        ({ kind }) => kind === ProviderTransactionKind.PAYMENT,
      );
    return paid?.cardLast4
      ? { brand: paid.cardBrand, last4: paid.cardLast4 }
      : null;
  }

  static isRefunding({ refunds }: PaymentWithMoney): boolean {
    return refunds.some(({ state }) => state === PaymentRefundState.PENDING);
  }

  /** The same rows as `UNRESOLVED_MONEY_WHERE`. */
  static unresolved({
    transactions,
    refunds,
  }: PaymentWithMoney): ProviderTransaction[] {
    return transactions.filter(
      ({ id, resolution, decision, kind }) =>
        !resolution &&
        (decision === TransactionDecision.NOT_APPLIED ||
          (TAKEN_BACK_KINDS.includes(kind) &&
            !refunds.some((refund) => refund.refundTransactionId === id))),
    );
  }

  static actions(payment: PaymentWithMoney): PaymentAction[] {
    if (
      payment.status !== SubscriptionPaymentStatus.PAID ||
      payment.source === PaymentSource.GIFT ||
      PaymentMoneyCalculator.isRefunding(payment)
    )
      return [];
    const { transaction, rest } = PaymentMoneyCalculator.of(payment);
    if (rest.lte(0)) return [];
    // Without a provider every refund is made by hand: «Вернуть» writes it down.
    return transaction
      ? [PaymentAction.REFUND, PaymentAction.RECORD_REFUND]
      : [PaymentAction.REFUND];
  }

  private static count(
    { refunds, transactions }: PaymentWithMoney,
    paid: Prisma.Decimal,
    transaction: ProviderTransaction | null,
  ): RefundableMoney {
    const own = refunds.filter(
      ({ transactionId }) => transactionId === (transaction?.id ?? null),
    );
    const outside = transaction
      ? transactions.filter(
          ({ id, kind, parentUid, providerCode, providerAccount }) =>
            TAKEN_BACK_KINDS.includes(kind) &&
            parentUid === transaction.uid &&
            providerCode === transaction.providerCode &&
            providerAccount === transaction.providerAccount &&
            !refunds.some((refund) => refund.refundTransactionId === id),
        )
      : [];
    const refunded = sum([
      ...own.filter(({ state }) => state === PaymentRefundState.SUCCEEDED),
      ...outside,
    ]);
    const moving = sum(
      own.filter(({ state }) => state === PaymentRefundState.PENDING),
    );
    return {
      transaction,
      refunded,
      rest: Prisma.Decimal.max(0, paid.minus(refunded).minus(moving)),
    };
  }
}

const sum = (rows: readonly { amount: Prisma.Decimal }[]) =>
  rows.reduce(
    (total, { amount }) => total.plus(amount),
    MoneyUtils.decimal(null),
  );
