import { Injectable } from '@nestjs/common';
import {
  PaymentRefund,
  PaymentRefundAccess,
  PaymentRefundReason,
  Prisma,
  ProviderTransaction,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../../../notifications/constants/email-admin.constants.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { conflict, sameOrThrow } from '../rules/refund-answers.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { OnlinePaymentCheckService } from '../../online/services/online-payment-check.service.js';
import { OnlineProviders } from '../../online/services/online-providers.service.js';
import { ProviderOperationService } from '../../online/services/provider-operation.service.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { RefundPreview } from '../interfaces/refund-preview.interface.js';
import { RefundRequest } from '../interfaces/refund-request.interface.js';
import { RefundTarget } from '../interfaces/refund-target.type.js';
import { RefundCompletionService } from './refund-completion.service.js';
import { RefundLedgerService } from './refund-ledger.service.js';
import { RefundDraftService } from './refund-draft.service.js';
import { RefundSettlementService } from './refund-settlement.service.js';

type Tx = Prisma.TransactionClient;

/** «Вернуть деньги» of an administrator. */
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
    private readonly drafts: RefundDraftService,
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
    return this.drafts.project(
      subscription,
      paymentId,
      target,
      { reason, requestedOn },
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
    let operationId: string | null = null;
    const refund = await this.subscriptions.withLock(
      brandId,
      async (subscription, tx) => {
        const repeated = await this.ledger.findByKey(
          request.idempotencyKey,
          tx,
        );
        if (repeated) return sameOrThrow(repeated, paymentId);
        await this.drafts.assertNonePending(paymentId, tx);
        const preview = await this.drafts.project(
          subscription,
          paymentId,
          target,
          request,
          tx,
          now,
        );
        assertAsShown(preview, request);
        const { transaction } = preview.money;
        if (transaction)
          this.assertProviderReturns(transaction, request.amount);
        else if (!request.reference)
          throw conflict(ErrorCode.BILLING_REFUND_REFERENCE_REQUIRED);
        const created = await this.drafts.create(
          subscription,
          preview,
          request,
          actor,
          tx,
          now,
        );
        if (transaction) {
          const sent = await this.withOperation(created, transaction, tx, now);
          operationId = sent.operationId;
          return sent;
        }
        return this.completion.complete(
          subscription,
          created,
          { finishedAt: now, refundTransactionId: null },
          actor,
          tx,
          now,
        );
      },
    );
    // Only whoever has written it down sends it: a pressed again button must not race with the first try.
    if (!operationId) return refund;
    await this.settlement.send(operationId);
    return this.ledger.findById(refund.id);
  }

  /** Returns everything that came and bought nothing. */
  async startWhole(
    transactionId: string,
    {
      idempotencyKey,
      comment,
    }: Pick<RefundRequest, 'idempotencyKey' | 'comment'>,
    actor: BillingActor,
    now = new Date(),
  ): Promise<PaymentRefund> {
    const target = { transactionId };
    const known = await this.ledger.findByKey(idempotencyKey);
    if (known) return sameOrThrow(known, await this.paymentIdOf(target));
    const reason = PaymentRefundReason.NOT_APPLIED;
    const requestedOn = TimeUtils.zonedDateStr(now, DEFAULT_ADMIN_TIMEZONE);
    const { calculation } = await this.preview(
      target,
      reason,
      requestedOn,
      now,
    );
    const { amount } = calculation;
    return this.start(
      target,
      {
        idempotencyKey,
        comment,
        reason,
        requestedOn,
        access: PaymentRefundAccess.KEEP,
        amount,
        reference: null,
        shown: { amount, endsAfter: null },
      },
      actor,
      now,
    );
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

function assertAsShown(
  { calculation, outcomes, money }: RefundPreview,
  { access, amount, comment, shown }: RefundRequest,
): void {
  const outcome = outcomes.find((candidate) => candidate.access === access);
  if (!outcome) throw conflict(ErrorCode.BILLING_REFUND_ACCESS_INVALID);
  if (
    !calculation.amount.eq(shown.amount) ||
    outcome.endsAfter?.getTime() !== shown.endsAfter?.getTime()
  )
    throw conflict(ErrorCode.BILLING_REFUND_CHANGED);
  if (amount.lte(0) || amount.gt(money.rest))
    throw conflict(ErrorCode.BILLING_REFUND_TOO_BIG);
  if (!amount.eq(calculation.amount) && !comment)
    throw conflict(ErrorCode.BILLING_REFUND_COMMENT_REQUIRED);
}
