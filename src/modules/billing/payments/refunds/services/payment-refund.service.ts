import { HttpStatus, Injectable } from '@nestjs/common';
import {
  MoneyResolution,
  PaymentRefund,
  PaymentRefundReason,
  Prisma,
  ProviderTransaction,
  ProviderTransactionKind,
  Subscription,
  SubscriptionPayment,
  TransactionDecision,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCodeEntry } from '../../../../../shared/interfaces/error-code-entry.interface.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { TAKEN_BACK_KINDS } from '../../../rules/unresolved-money.rules.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { OnlinePaymentCheckService } from '../../online/services/online-payment-check.service.js';
import { OnlineProviders } from '../../online/services/online-providers.service.js';
import { ProviderOperationService } from '../../online/services/provider-operation.service.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { OutsideRefund } from '../interfaces/outside-refund.interface.js';
import { RefundPreview } from '../interfaces/refund-preview.interface.js';
import { RefundRequest } from '../interfaces/refund-request.interface.js';
import { RefundTarget } from '../interfaces/refund-target.type.js';
import { RefundCompletionService } from './refund-completion.service.js';
import { RefundLedgerService } from './refund-ledger.service.js';
import { RefundProjectionService } from './refund-projection.service.js';
import { RefundSettlementService } from './refund-settlement.service.js';

type Tx = Prisma.TransactionClient;

/** «Вернуть деньги» and «Записать сделанный возврат» of an administrator. */
@Injectable()
export class PaymentRefundService {
  constructor(
    private readonly db: DatabaseService,
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly providers: OnlineProviders,
    private readonly operations: ProviderOperationService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly ledger: RefundLedgerService,
    private readonly projections: RefundProjectionService,
    private readonly completion: RefundCompletionService,
    private readonly settlement: RefundSettlementService,
  ) {}

  /** What the refund would be, without writing. */
  async preview(
    target: RefundTarget,
    reason: PaymentRefundReason,
    requestedOn: string,
    now = new Date(),
  ): Promise<RefundPreview> {
    const paymentId = await this.paymentIdOf(target);
    const { brandId } = await this.payments.findById(paymentId);
    const subscription = await this.subscriptions.findByBrandOrThrow(brandId);
    return this.project(
      subscription,
      paymentId,
      target,
      reason,
      requestedOn,
      this.db,
      now,
    );
  }

  /** Written down first, asked for after that: whatever happens then, the job finds the end. */
  async start(
    target: RefundTarget,
    request: RefundRequest,
    actor: BillingActor,
    now = new Date(),
  ): Promise<PaymentRefund> {
    const paymentId = await this.paymentIdOf(target);
    const { brandId, purpose } = await this.payments.findById(paymentId);
    const known = await this.ledger.findByKey(request.idempotencyKey);
    if (known) return sameOrThrow(known, paymentId);
    // Money that is coming right now would change what there is to return.
    await this.checks.beforeChange(brandId, purpose, actor);
    const refund = await this.subscriptions.withLock(
      brandId,
      async (subscription, tx) => {
        const repeated = await this.ledger.findByKey(
          request.idempotencyKey,
          tx,
        );
        if (repeated) return sameOrThrow(repeated, paymentId);
        await this.assertNonePending(paymentId, tx);
        const { reason, requestedOn } = request;
        const preview = await this.project(
          subscription,
          paymentId,
          target,
          reason,
          requestedOn,
          tx,
          now,
        );
        assertAsShown(preview, request);
        const { transaction } = preview.money;
        if (transaction)
          this.assertProviderReturns(transaction, request.amount);
        else if (!request.reference)
          throw conflict(ErrorCode.BILLING_REFUND_REFERENCE_REQUIRED);
        const created = await this.create(preview, request, actor, tx, now);
        return transaction
          ? this.withOperation(created, transaction, tx, now)
          : this.completion.complete(
              subscription,
              created,
              { finishedAt: now, refundTransactionId: null },
              actor,
              tx,
              now,
            );
      },
    );
    if (!refund.operationId) return refund;
    await this.settlement.send(refund.operationId);
    return this.ledger.findById(refund.id);
  }

  /** Returns everything that came and bought nothing. */
  async startWhole(
    transactionId: string,
    request: Omit<RefundRequest, 'amount' | 'shown'>,
    actor: BillingActor,
    now = new Date(),
  ): Promise<PaymentRefund> {
    const target = { transactionId };
    const known = await this.ledger.findByKey(request.idempotencyKey);
    if (known) return sameOrThrow(known, await this.paymentIdOf(target));
    const { reason, requestedOn } = request;
    const { calculation } = await this.preview(
      target,
      reason,
      requestedOn,
      now,
    );
    const { amount } = calculation;
    const shown = { amount, endsAfter: null };
    return this.start(target, { ...request, amount, shown }, actor, now);
  }

  /**
   * The money has gone back past us and the provider has not told about it: nothing is sent, the access is put in order.
   * Told or going to be, the movement is recognized by its amount.
   */
  async recordOutside(
    paymentId: string,
    outside: OutsideRefund,
    actor: BillingActor,
    now = new Date(),
  ): Promise<PaymentRefund> {
    const { brandId } = await this.payments.findById(paymentId);
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const { transaction, rest } = await this.ledger.moneyOf(paymentId, tx);
      if (!transaction) throw conflict(ErrorCode.BILLING_REFUND_NOT_POSSIBLE);
      const movement = await this.ledger.findUnresolved(
        transaction,
        outside.amount,
        tx,
      );
      if (!movement && outside.amount.gt(rest))
        throw conflict(ErrorCode.BILLING_REFUND_TOO_BIG);
      return this.record(
        subscription,
        paymentId,
        outside,
        movement,
        actor,
        tx,
        now,
      );
    });
  }

  /** The same for a refund or a dispute the provider has told about. */
  async recordMovement(
    transactionId: string,
    {
      access,
      ...rest
    }: Pick<
      OutsideRefund,
      'idempotencyKey' | 'access' | 'comment' | 'reference'
    >,
    actor: BillingActor,
    now = new Date(),
  ): Promise<PaymentRefund> {
    const { paymentId } = await this.ledger.findTransaction(transactionId);
    const { brandId } = await this.payments.findById(paymentId);
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const movement = await this.ledger.findTransaction(transactionId, tx);
      const { transaction } = await this.ledger.moneyOf(paymentId, tx);
      const repeated = await this.ledger.findByKey(rest.idempotencyKey, tx);
      if (repeated) return sameOrThrow(repeated, paymentId);
      if (
        movement.resolution ||
        !TAKEN_BACK_KINDS.includes(movement.kind) ||
        !transaction ||
        movement.parentUid !== transaction.uid
      )
        throw conflict(ErrorCode.BILLING_REFUND_NOT_POSSIBLE);
      return this.record(
        subscription,
        paymentId,
        {
          ...rest,
          access,
          amount: movement.amount,
          refundedOn: TimeUtils.zonedDateStr(
            movement.occurredAt,
            subscription.timezone,
          ),
        },
        movement,
        actor,
        tx,
        now,
      );
    });
  }

  private async record(
    subscription: SubscriptionWithPlan,
    paymentId: string,
    outside: OutsideRefund,
    movement: ProviderTransaction | null,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<PaymentRefund> {
    const repeated = await this.ledger.findByKey(outside.idempotencyKey, tx);
    if (repeated) return sameOrThrow(repeated, paymentId);
    await this.assertNonePending(paymentId, tx);
    const reason = PaymentRefundReason.OUTSIDE;
    const { refundedOn } = outside;
    const preview = await this.project(
      subscription,
      paymentId,
      { paymentId },
      reason,
      refundedOn,
      tx,
      now,
    );
    if (!preview.outcomes.some(({ access }) => access === outside.access))
      throw conflict(ErrorCode.BILLING_REFUND_ACCESS_INVALID);
    const refund = await this.create(
      preview,
      { ...outside, reason, requestedOn: refundedOn },
      actor,
      tx,
      now,
    );
    if (movement)
      await tx.providerTransaction.update({
        where: { id: movement.id },
        data: {
          resolution: MoneyResolution.RECORDED,
          resolvedAt: now,
          resolvedById: actor.id,
          note: outside.comment,
        },
      });
    return this.completion.complete(
      subscription,
      refund,
      {
        finishedAt:
          movement?.occurredAt ?? dayStart(refundedOn, subscription, now),
        refundTransactionId: movement?.id ?? null,
      },
      actor,
      tx,
      now,
    );
  }

  private async project(
    subscription: SubscriptionWithPlan,
    paymentId: string,
    target: RefundTarget,
    reason: PaymentRefundReason,
    requestedOn: string,
    tx: Tx,
    now: Date,
  ): Promise<RefundPreview> {
    const payment = await this.payments.findById(paymentId, tx);
    if ('transactionId' in target) {
      const transaction = await tx.providerTransaction.findUniqueOrThrow({
        where: { id: target.transactionId },
      });
      if (
        transaction.kind !== ProviderTransactionKind.PAYMENT ||
        transaction.decision !== TransactionDecision.NOT_APPLIED ||
        transaction.resolution
      )
        throw conflict(ErrorCode.BILLING_REFUND_NOT_POSSIBLE);
      const money = await this.ledger.moneyOfTransaction(transaction, tx);
      return {
        payment,
        money,
        ...RefundProjectionService.moneyOnly(transaction.amount, money),
      };
    }
    const money = await this.ledger.moneyOf(payment.id, tx);
    const projection = await this.projections.project(
      subscription,
      payment,
      {
        reason,
        letterAt: dayStart(requestedOn, subscription, now),
        refunded: money.refunded,
        now,
      },
      tx,
    );
    return { payment, money, ...projection };
  }

  private create(
    { payment, money, calculation }: RefundPreview,
    request: Pick<
      RefundRequest,
      | 'idempotencyKey'
      | 'reason'
      | 'requestedOn'
      | 'access'
      | 'amount'
      | 'comment'
      | 'reference'
    >,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<PaymentRefund> {
    const { idempotencyKey, reason, access, amount, comment, reference } =
      request;
    return tx.paymentRefund.create({
      data: {
        idempotencyKey,
        paymentId: payment.id,
        transactionId: money.transaction?.id,
        reason,
        access,
        amount,
        currency: money.transaction?.currency ?? payment.currency,
        calculation: JSON.parse(
          JSON.stringify(calculation),
        ) as Prisma.InputJsonObject,
        comment,
        reference,
        requestedOn: new Date(request.requestedOn),
        createdById: actor.id,
        createdAt: now,
      },
    });
  }

  private async withOperation(
    refund: PaymentRefund,
    transaction: ProviderTransaction,
    tx: Tx,
    now: Date,
  ): Promise<PaymentRefund> {
    const { id } = await this.operations.createRefund(
      refund,
      transaction,
      tx,
      now,
    );
    return tx.paymentRefund.update({
      where: { id: refund.id },
      data: { operationId: id },
    });
  }

  private async assertNonePending(paymentId: string, tx: Tx): Promise<void> {
    if (await this.ledger.hasPending(paymentId, tx))
      throw conflict(ErrorCode.BILLING_REFUND_PENDING);
  }

  private assertProviderReturns(
    { providerCode, providerAccount, amount: paid }: ProviderTransaction,
    amount: Prisma.Decimal,
  ): void {
    const refunds = this.providers.find(providerCode, providerAccount)?.refunds;
    if (!refunds || (!refunds.partial && !amount.eq(paid)))
      throw conflict(ErrorCode.BILLING_REFUND_NOT_SUPPORTED);
  }

  private async paymentIdOf(target: RefundTarget): Promise<string> {
    return 'paymentId' in target
      ? target.paymentId
      : (await this.ledger.findTransaction(target.transactionId)).paymentId;
  }
}

/** The day must not be ahead: a month that has not begun would count as begun. */
function dayStart(
  date: string,
  { timezone }: Pick<Subscription, 'timezone'>,
  now: Date,
): Date {
  const start = TimeUtils.zonedDateStart(date, timezone);
  if (start > now)
    throw new AppException(
      ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  return start;
}

function assertAsShown(
  { calculation, outcomes, money }: RefundPreview,
  { reason, access, amount, comment, shown }: RefundRequest,
): void {
  const outcome = outcomes.find((candidate) => candidate.access === access);
  if (!outcome) throw conflict(ErrorCode.BILLING_REFUND_ACCESS_INVALID);
  if (
    !calculation.amount.eq(shown.amount) ||
    outcome.endsAfter?.getTime() !== shown.endsAfter?.getTime()
  )
    throw conflict(ErrorCode.BILLING_REFUND_CHANGED);
  // Money that bought nothing goes back whole: there is nothing to keep the rest for.
  if (
    reason === PaymentRefundReason.NOT_APPLIED &&
    !amount.eq(calculation.amount)
  )
    throw conflict(ErrorCode.BILLING_REFUND_CHANGED);
  if (amount.lte(0) || amount.gt(money.rest))
    throw conflict(ErrorCode.BILLING_REFUND_TOO_BIG);
  if (!amount.eq(calculation.amount) && !comment)
    throw conflict(ErrorCode.BILLING_REFUND_COMMENT_REQUIRED);
}

function sameOrThrow(
  refund: PaymentRefund,
  paymentId: SubscriptionPayment['id'],
): PaymentRefund {
  if (refund.paymentId !== paymentId)
    throw conflict(ErrorCode.PAYMENT_IDEMPOTENCY_CONFLICT);
  return refund;
}

const conflict = (code: ErrorCodeEntry) =>
  new AppException(code, HttpStatus.CONFLICT);
