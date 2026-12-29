import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PaymentRefund,
  PaymentRefundAccess,
  Prisma,
  ProviderTransactionKind,
  RenewalStopReason,
  Subscription,
  SubscriptionPaymentPurpose,
  TransactionDecision,
} from '@prisma/client';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { RenewalConsentService } from '../../renewals/services/renewal-consent.service.js';
import { RefundPreview } from '../interfaces/refund-preview.interface.js';
import { RefundRequest } from '../interfaces/refund-request.interface.js';
import { RefundTarget } from '../interfaces/refund-target.type.js';
import { conflict } from '../rules/refund-answers.js';
import { RefundLedgerService } from './refund-ledger.service.js';
import { RefundProjectionService } from './refund-projection.service.js';

type Tx = Prisma.TransactionClient;

/** Counts a refund and writes it down as not finished: the same for the ones we make and the ones we only record. */
@Injectable()
export class RefundDraftService {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly ledger: RefundLedgerService,
    private readonly projections: RefundProjectionService,
    private readonly renewals: RenewalConsentService,
  ) {}

  /** What the refund would be. */
  async project(
    subscription: SubscriptionWithPlan,
    paymentId: string,
    target: RefundTarget,
    { reason, requestedOn }: Pick<RefundRequest, 'reason' | 'requestedOn'>,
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

  /** What is given back is not bought again by itself: it stops now, not when the money has gone. */
  async create(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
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
    if (
      access !== PaymentRefundAccess.KEEP &&
      payment.purpose !== SubscriptionPaymentPurpose.OTHER
    )
      await this.renewals.stop(
        subscription,
        {
          purposes: [payment.purpose],
          reason: RenewalStopReason.REFUND,
          actor,
        },
        tx,
        now,
      );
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

  async assertNonePending(paymentId: string, tx: Tx): Promise<void> {
    if (await this.ledger.hasPending(paymentId, tx))
      throw conflict(ErrorCode.BILLING_REFUND_PENDING);
  }
}

/** The day must not be ahead: a month that has not begun would count as begun. */
export function dayStart(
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
