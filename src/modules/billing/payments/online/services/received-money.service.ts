import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  MoneyResolution,
  NotAppliedReason,
  PaymentRefundState,
  Prisma,
  ProviderTransaction,
  ProviderTransactionKind,
  SubscriptionEventType,
  RenewalStopReason,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  SubscriptionPaymentStatus,
  TransactionDecision,
} from '@prisma/client';
import { MoneyAction } from '../../../enums/money-action.enum.js';
import { PaymentCloseReason } from '../../../enums/payment-close-reason.enum.js';
import { DatabaseService } from '../../../../../database/database.service.js';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { DomainEventPublisher } from '../../../../domain-events/services/domain-event-publisher.service.js';
import { EventPayload } from '../../../compute/event-payload.js';
import { BillingActors } from '../../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../../constants/subscription-subject.js';
import {
  SubscriptionPaymentNotApplied,
  SubscriptionPaymentReversed,
} from '../../../events/billing.events.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import {
  moneyActions,
  UNRESOLVED_MONEY_WHERE,
} from '../../../rules/unresolved-money.rules.js';
import { SubscriptionEventService } from '../../../subscriptions/services/subscription-event.service.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { PaymentCompletionService } from '../../services/payment-completion.service.js';
import { PaymentRequestService } from '../../services/payment-request.service.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
import { OperationWithPayment } from '../interfaces/operation-with-payment.interface.js';
import { RefundLedgerService } from '../../refunds/services/refund-ledger.service.js';
import { RenewalConsentService } from '../../renewals/services/renewal-consent.service.js';
import { MoneyAcceptanceService } from './money-acceptance.service.js';

type Tx = Prisma.TransactionClient;

const MAX_URL = 2048;

/**
 * Owns ProviderTransaction. Money that has moved is written down first, whatever our rules say, and only then decided
 * about. A row left undecided by a failure is decided on the next try.
 */
@Injectable()
export class ReceivedMoneyService {
  private readonly logger = new Logger(ReceivedMoneyService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly payments: SubscriptionPaymentService,
    private readonly acceptance: MoneyAcceptanceService,
    private readonly completion: PaymentCompletionService,
    private readonly requests: PaymentRequestService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
    private readonly ledger: RefundLedgerService,
    private readonly renewals: RenewalConsentService,
  ) {}

  /** `money` has succeeded and belongs to the operation. Safe to repeat and to run side by side. */
  async receive(
    operation: OperationWithPayment,
    money: OnlineTransaction,
  ): Promise<void> {
    const row = await this.write(operation, money);
    if (row.decision === TransactionDecision.PENDING)
      await this.decide(operation, row, money);
  }

  findById(id: string): Promise<ProviderTransaction> {
    return this.db.providerTransaction.findUniqueOrThrow({ where: { id } });
  }

  /** The operation that took this payment. */
  async operationOf(
    providerCode: string,
    providerAccount: string,
    uid: string,
  ): Promise<string | null> {
    const row = await this.db.providerTransaction.findUnique({
      where: {
        providerCode_providerAccount_uid: {
          providerCode,
          providerAccount,
          uid,
        },
      },
      select: { operationId: true },
    });
    return row?.operationId ?? null;
  }

  private async write(
    operation: OperationWithPayment,
    money: OnlineTransaction,
  ): Promise<ProviderTransaction> {
    const { providerCode, providerAccount, payment } = operation;
    const isPayment = money.kind === OnlineTransactionKind.PAYMENT;
    const key = { providerCode, providerAccount, uid: money.uid };
    const write = async (tx: Tx) => {
      const { count } = await tx.providerTransaction.createMany({
        data: {
          ...key,
          kind: ProviderTransactionKind[money.kind],
          operationId: operation.id,
          paymentId: payment.id,
          parentUid: money.parentUid,
          amount: money.amount,
          currency: money.currency,
          isTest: money.isTest,
          occurredAt: money.paidAt ?? new Date(),
          cardBrand: money.card?.brand,
          cardLast4: money.card?.last4,
          receiptUrl:
            money.receiptUrl && money.receiptUrl.length <= MAX_URL
              ? money.receiptUrl
              : null,
          decision: isPayment
            ? TransactionDecision.PENDING
            : TransactionDecision.RECORDED,
        },
        skipDuplicates: true,
      });
      const row = await tx.providerTransaction.findUniqueOrThrow({
        where: { providerCode_providerAccount_uid: key },
      });
      // The cardholder says they have not paid: the card must not be charged again, whatever is known of the money.
      if (count && row.kind === ProviderTransactionKind.CHARGEBACK)
        await this.renewals.stop(
          { id: payment.subscriptionId, brandId: payment.brandId },
          {
            reason: RenewalStopReason.DISPUTE,
            actor: BillingActors.provider(),
          },
          tx,
          new Date(),
        );
      if (count && !isPayment && !(await this.isRecorded(row, tx)))
        await this.tellReversed(operation, row, tx);
      return row;
    };
    // Money that went back may be written down by an administrator at the same moment: it must not count twice.
    return isPayment
      ? this.db.$transaction(write)
      : this.subscriptions.withLock(payment.brandId, (_, tx) => write(tx));
  }

  /** «Засчитать»: an administrator gives what the money was for after all. Our own rules may still refuse. */
  async applyByHand(
    transactionId: string,
    actor: BillingActor,
  ): Promise<string> {
    const { paymentId } = await this.ledger.findTransaction(transactionId);
    const { brandId } = await this.payments.findById(paymentId);
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const row = await this.ledger.findTransaction(transactionId, tx);
      const { status } = await this.payments.findById(paymentId, tx);
      if (
        !isHeld(row) ||
        !moneyActions(row, {
          isPaid: status === SubscriptionPaymentStatus.PAID,
          appliedUid: null,
        }).includes(MoneyAction.APPLY)
      )
        throw new AppException(
          ErrorCode.BILLING_MONEY_NOT_APPLICABLE,
          HttpStatus.CONFLICT,
        );
      if (await this.ledger.hasPending(paymentId, tx))
        throw new AppException(
          ErrorCode.BILLING_REFUND_PENDING,
          HttpStatus.CONFLICT,
        );
      const now = new Date();
      await this.apply(subscription, row, tx, now, actor);
      await tx.providerTransaction.update({
        where: { id: row.id },
        data: {
          resolution: MoneyResolution.APPLIED,
          resolvedAt: now,
          resolvedById: actor.id,
        },
      });
    });
    return paymentId;
  }

  /** «Закрыть без действий». */
  async close(
    transactionId: string,
    note: string,
    actor: BillingActor,
  ): Promise<string> {
    const { paymentId } = await this.ledger.findTransaction(transactionId);
    const { brandId } = await this.payments.findById(paymentId);
    await this.subscriptions.withLock(brandId, async (_, tx) => {
      if (await this.ledger.hasPending(paymentId, tx))
        throw new AppException(
          ErrorCode.BILLING_REFUND_PENDING,
          HttpStatus.CONFLICT,
        );
      const { count } = await tx.providerTransaction.updateMany({
        where: { id: transactionId, ...UNRESOLVED_MONEY_WHERE },
        data: {
          resolution: MoneyResolution.CLOSED,
          resolvedAt: new Date(),
          resolvedById: actor.id,
          note,
        },
      });
      if (!count)
        throw new AppException(
          ErrorCode.BILLING_MONEY_RESOLVED,
          HttpStatus.CONFLICT,
        );
    });
    return paymentId;
  }

  /** Nobody has to be told: an administrator has written it down before, or it is the held money going back. */
  private async isRecorded(row: ProviderTransaction, tx: Tx): Promise<boolean> {
    if (
      !(await this.ledger.claimRecorded(row, tx)) &&
      !(await this.returnsHeld(row, tx))
    )
      return false;
    await tx.providerTransaction.update({
      where: { id: row.id },
      data: { resolution: MoneyResolution.RECORDED, resolvedAt: new Date() },
    });
    return true;
  }

  /** Money that bought nothing has been returned whole past us: nothing is left to decide. */
  private async returnsHeld(
    { parentUid, providerCode, providerAccount, amount }: ProviderTransaction,
    tx: Tx,
  ): Promise<boolean> {
    if (!parentUid) return false;
    const { count } = await tx.providerTransaction.updateMany({
      where: {
        providerCode,
        providerAccount,
        uid: parentUid,
        decision: TransactionDecision.NOT_APPLIED,
        resolution: null,
        amount,
        refunds: { none: { state: PaymentRefundState.PENDING } },
      },
      data: { resolution: MoneyResolution.REFUNDED, resolvedAt: new Date() },
    });
    return count > 0;
  }

  private async decide(
    operation: OperationWithPayment,
    row: ProviderTransaction,
    money: OnlineTransaction,
  ): Promise<void> {
    try {
      await this.underLock(row, async (subscription, tx, now) => {
        const refusal = await this.acceptance.refusal(
          subscription,
          row.paymentId,
          operation.isTest,
          row,
          tx,
        );
        if (refusal) return this.reject(subscription, row, refusal, tx, now);
        const payment = await this.apply(subscription, row, tx, now);
        await this.renewals.afterPayment(
          subscription,
          payment,
          operation,
          money,
          tx,
          now,
        );
      });
    } catch (error) {
      // A rule of ours refused halfway: everything is rolled back, the money is still there. Anything else is tried again.
      if (!(error instanceof HttpException)) throw error;
      this.logger.warn(
        `money not applied: payment ${row.paymentId}, transaction ${row.id}: ${error.message}`,
      );
      await this.underLock(row, (subscription, tx, now) =>
        this.reject(subscription, row, reasonOf(error), tx, now),
      );
    }
  }

  /**
   * Runs once: whoever comes second finds the row decided. `now` is taken under the lock: a later payment is recognized
   * by the time of the earlier one.
   */
  private async underLock(
    row: ProviderTransaction,
    act: (
      subscription: SubscriptionWithPlan,
      tx: Tx,
      now: Date,
    ) => Promise<void>,
  ): Promise<void> {
    const { brandId } = await this.payments.findById(row.paymentId);
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const { decision } = await tx.providerTransaction.findUniqueOrThrow({
        where: { id: row.id },
        select: { decision: true },
      });
      if (decision === TransactionDecision.PENDING)
        await act(subscription, tx, new Date());
    });
  }

  private async apply(
    subscription: SubscriptionWithPlan,
    row: ProviderTransaction,
    tx: Tx,
    now: Date,
    actor: BillingActor = BillingActors.provider(),
  ): Promise<SubscriptionPayment> {
    const payment = await this.payments.findById(row.paymentId, tx);
    const paidAt = clamp(row.occurredAt, payment.createdAt, now);
    await this.completion.complete(
      subscription,
      payment,
      { paidAt, method: SubscriptionPaymentMethod.CARD },
      actor,
      tx,
      now,
    );
    await tx.providerTransaction.update({
      where: { id: row.id },
      data: {
        decision: TransactionDecision.APPLIED,
        reason: null,
        decidedAt: now,
      },
    });
    return payment;
  }

  private async reject(
    subscription: SubscriptionWithPlan,
    row: ProviderTransaction,
    reason: NotAppliedReason,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    await tx.providerTransaction.update({
      where: { id: row.id },
      data: {
        decision: TransactionDecision.NOT_APPLIED,
        reason,
        decidedAt: now,
      },
    });
    const payment = await this.payments.findById(row.paymentId, tx);
    const actor = BillingActors.provider();
    if (payment.status === SubscriptionPaymentStatus.PENDING)
      await this.requests.closeUnpaid(
        payment,
        actor,
        PaymentCloseReason.MoneyNotApplied,
        tx,
      );
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_NOT_APPLIED,
      actor,
      { ...EventPayload.payment(payment), ...received(row), reason },
      tx,
    );
    await this.publisher.publish(tx, SubscriptionPaymentNotApplied, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        transactionId: row.id,
        reason,
      },
    });
  }

  private async tellReversed(
    { payment }: OperationWithPayment,
    row: ProviderTransaction,
    tx: Tx,
  ): Promise<void> {
    const { subscriptionId, brandId } = payment;
    const actor = BillingActors.provider();
    await this.events.record(
      { id: subscriptionId, brandId },
      row.kind === ProviderTransactionKind.CHARGEBACK
        ? SubscriptionEventType.PAYMENT_DISPUTED
        : SubscriptionEventType.PAYMENT_REFUNDED_OUTSIDE,
      actor,
      { ...EventPayload.payment(payment), ...received(row) },
      tx,
    );
    await this.publisher.publish(tx, SubscriptionPaymentReversed, {
      brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscriptionId },
      data: { subscriptionId, paymentId: payment.id, transactionId: row.id },
    });
  }
}

const isHeld = ({ decision, resolution }: ProviderTransaction) =>
  decision === TransactionDecision.NOT_APPLIED && !resolution;

function reasonOf(error: HttpException): NotAppliedReason {
  return error instanceof AppException &&
    error.errorCode === ErrorCode.AI_UPGRADE_OUTDATED.code
    ? NotAppliedReason.AI_OUTDATED
    : NotAppliedReason.RULE;
}

function received({ amount, currency }: ProviderTransaction) {
  return {
    receivedAmount: MoneyUtils.quantize(amount),
    receivedCurrency: currency,
  };
}

/** The clock of a provider may run ahead of ours or behind it. */
function clamp(moment: Date, from: Date, to: Date): Date {
  if (moment < from) return from;
  return moment > to ? to : moment;
}
