import { Injectable } from '@nestjs/common';
import {
  MoneyResolution,
  PaymentRefund,
  PaymentRefundReason,
  Prisma,
  ProviderTransaction,
} from '@prisma/client';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { TAKEN_BACK_KINDS } from '../../../rules/unresolved-money.rules.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { OutsideRefund } from '../interfaces/outside-refund.interface.js';
import { conflict, sameOrThrow } from '../rules/refund-answers.js';
import { RefundCompletionService } from './refund-completion.service.js';
import { dayStart, RefundDraftService } from './refund-draft.service.js';
import { RefundLedgerService } from './refund-ledger.service.js';

type Tx = Prisma.TransactionClient;

/** «Записать возврат» of an administrator: the money has gone back already, nothing is sent. */
@Injectable()
export class OutsideRefundService {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly ledger: RefundLedgerService,
    private readonly drafts: RefundDraftService,
    private readonly completion: RefundCompletionService,
  ) {}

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
      const repeated = await this.ledger.findByKey(outside.idempotencyKey, tx);
      if (repeated) return sameOrThrow(repeated, paymentId);
      const { transaction, rest } = await this.ledger.moneyOf(paymentId, tx);
      if (!transaction) throw conflict(ErrorCode.BILLING_REFUND_NOT_POSSIBLE);
      const movement = await this.ledger.findMovementBack(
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
      const repeated = await this.ledger.findByKey(rest.idempotencyKey, tx);
      if (repeated) return sameOrThrow(repeated, paymentId);
      const { transaction } = await this.ledger.moneyOf(paymentId, tx);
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
    await this.drafts.assertNonePending(paymentId, tx);
    const reason = PaymentRefundReason.OUTSIDE;
    const { refundedOn } = outside;
    const preview = await this.drafts.project(
      subscription,
      paymentId,
      { paymentId },
      { reason, requestedOn: refundedOn },
      tx,
      now,
    );
    if (!preview.outcomes.some(({ access }) => access === outside.access))
      throw conflict(ErrorCode.BILLING_REFUND_ACCESS_INVALID);
    const refund = await this.drafts.create(
      subscription,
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
}
