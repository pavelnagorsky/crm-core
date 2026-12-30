import { Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  ProviderOperationState,
  RenewalProblem,
  SubscriptionNoticeKind,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { paymentDescription } from '../../../compute/payment-description.js';
import { BillingActors } from '../../../constants/billing-actors.js';
import { RenewalTerm } from '../../../interfaces/renewal-term.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionNoticeService } from '../../../subscriptions/services/subscription-notice.service.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { CheckSchedule } from '../../online/compute/check-schedule.js';
import {
  LAST_CHECK_MS,
  LAST_REPEAT_MS,
  NEVER_BEGAN_MS,
} from '../../online/constants/online-payment-timing.js';
import { OnlineDeclineReason } from '../../online/enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../../online/enums/online-outcome.enum.js';
import { SettlementResult } from '../../online/enums/settlement-result.enum.js';
import { OnlineDecline } from '../../online/interfaces/online-decline.interface.js';
import { OnlineTransaction } from '../../online/interfaces/online-transaction.interface.js';
import { OperationResult } from '../../online/interfaces/operation-result.type.js';
import { OperationWithPayment } from '../../online/interfaces/operation-with-payment.interface.js';
import { OnlineProviders } from '../../online/services/online-providers.service.js';
import { ProviderOperationService } from '../../online/services/provider-operation.service.js';
import { ReceivedMoneyService } from '../../online/services/received-money.service.js';
import { WebhookAddresses } from '../../online/services/webhook-addresses.service.js';
import { PaymentRequestService } from '../../services/payment-request.service.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { RenewalScheduleCalculator } from '../compute/renewal-schedule.calculator.js';
import {
  CHARGE_CHECKS_MS,
  CHARGE_REPEAT_MS,
} from '../constants/renewal-timing.js';
import { AttemptWithCard } from '../interfaces/attempt-with-card.interface.js';
import { RenewalAttemptService } from './renewal-attempt.service.js';
import { RenewalConsentService } from './renewal-consent.service.js';
import { RenewalTermService } from './renewal-term.service.js';
import { SavedCardService } from './saved-card.service.js';

type Tx = Prisma.TransactionClient;
/** How a failure is told and what stays with the auto-renewal when there are no more tries. */
type FailureNotices = Record<'plan' | 'ai', SubscriptionNoticeKind> & {
  problem: RenewalProblem;
};

const FAILED: FailureNotices = {
  plan: SubscriptionNoticeKind.RENEWAL_FAILED,
  ai: SubscriptionNoticeKind.AI_RENEWAL_FAILED,
  problem: RenewalProblem.CHARGE_FAILED,
};
const NOT_KNOWN: FailureNotices = {
  plan: SubscriptionNoticeKind.RENEWAL_UNKNOWN,
  ai: SubscriptionNoticeKind.AI_RENEWAL_UNKNOWN,
  problem: RenewalProblem.CHARGE_UNKNOWN,
};

const UNKNOWN: OperationResult = {
  outcome: OnlineOutcome.UNKNOWN,
  transaction: null,
};

const refused = (
  code: string,
  canRetry: boolean,
  reason = OnlineDeclineReason.DECLINED,
): OnlineDecline => ({ code, canRetry, reason });

/**
 * Charges a saved card and brings the charge to its end. The same id is sent again only while the provider remembers it:
 * later we ask and never send, so the money is not taken twice.
 */
@Injectable()
export class ChargeSettlementService {
  private readonly logger = new Logger(ChargeSettlementService.name);

  constructor(
    private readonly providers: OnlineProviders,
    private readonly addresses: WebhookAddresses,
    private readonly operations: ProviderOperationService,
    private readonly money: ReceivedMoneyService,
    private readonly requests: PaymentRequestService,
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly notices: SubscriptionNoticeService,
    private readonly consents: RenewalConsentService,
    private readonly attempts: RenewalAttemptService,
    private readonly cards: SavedCardService,
    private readonly terms: RenewalTermService,
  ) {}

  /** The first try, right after the payment is written down. Never inside a transaction. */
  async send(operationId: string): Promise<void> {
    const operation = await this.operations.find(operationId);
    if (operation?.state === ProviderOperationState.CREATED)
      await this.charge(operation, false, new Date());
  }

  /** `payments`: what the provider shows, no money among it; null: it has not answered. */
  async settle(
    operation: OperationWithPayment,
    payments: OnlineTransaction[] | null,
    now: Date,
  ): Promise<SettlementResult> {
    const { state } = operation;
    if (state === ProviderOperationState.SUCCEEDED) {
      await this.operations.update(operation.id, { nextCheckAt: null });
      return SettlementResult.PAID;
    }
    if (state === ProviderOperationState.DECLINED) {
      await this.operations.update(operation.id, {
        nextCheckAt: CheckSchedule.next(operation, now),
      });
      return SettlementResult.UNPAID;
    }
    if (!payments) return this.wait(operation, null, now);
    const [shown] = payments;
    if (shown)
      return this.take(
        operation,
        { outcome: shown.outcome, transaction: shown },
        now,
      );
    // Known to it before: a search may lag.
    if (state === ProviderOperationState.OPEN)
      return this.wait(operation, null, now);
    const age = ageOf(operation, now);
    if (age >= NEVER_BEGAN_MS)
      return this.refuse(operation, refused('never_began', true), now);
    if (
      state === ProviderOperationState.CREATED &&
      age >= CHARGE_REPEAT_MS &&
      age <= LAST_REPEAT_MS &&
      (await this.isStillWanted(operation, now))
    )
      return this.charge(operation, true, now);
    return this.wait(operation, null, now);
  }

  /**
   * An hour has passed: the renewal may be switched off, the access closed or the time paid for otherwise. Then we only
   * go on asking, the first try may still turn up.
   */
  private isStillWanted(
    { paymentId, payment: { brandId } }: OperationWithPayment,
    now: Date,
  ): Promise<boolean> {
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const { status } = await this.payments.findById(paymentId, tx);
      const attempt = await this.attempts.findByPayment(paymentId, tx);
      if (status !== SubscriptionPaymentStatus.PENDING || !attempt)
        return false;
      const term = await this.terms.of(subscription, attempt.purpose, tx, now);
      return (
        !attempt.consent.disabledAt &&
        !!term &&
        !term.problem &&
        isOf(attempt, term)
      );
    });
  }

  private async charge(
    operation: OperationWithPayment,
    isRepeat: boolean,
    now: Date,
  ): Promise<SettlementResult> {
    const attempt = await this.attempts.findByPayment(operation.paymentId);
    const token = attempt && this.cards.tokenOf(attempt.card);
    // The card was deleted before anything was sent, or the provider has not heard of the charge for an hour.
    if (!token) {
      const other = await this.cards.findWorking(
        operation.payment.subscriptionId,
      );
      return this.refuse(
        operation,
        refused('card_deleted', !!other, OnlineDeclineReason.CARD_INVALID),
        now,
      );
    }
    return this.take(
      operation,
      await this.ask(operation, attempt, token, isRepeat),
      now,
    );
  }

  private async ask(
    operation: OperationWithPayment,
    { number }: AttemptWithCard,
    savedCardRef: string,
    isRepeat: boolean,
  ): Promise<OperationResult> {
    const { id, providerCode, providerAccount, payment } = operation;
    const provider = this.providers.find(providerCode, providerAccount);
    if (!provider?.savedCards) {
      this.logger.error(
        `charge ${id} is of ${providerCode} ${providerAccount}, which is not set up`,
      );
      return UNKNOWN;
    }
    try {
      return await provider.savedCards.charge({
        operationId: id,
        savedCardRef,
        amount: payment.amount,
        currency: payment.currency,
        description: paymentDescription(payment),
        notifyUrl: this.addresses.notify(provider),
        afterDecline: number > 1,
        isRepeat,
      });
    } catch (error) {
      this.logger.error(`charge ${id} not sent: ${String(error)}`);
      return UNKNOWN;
    }
  }

  private async take(
    operation: OperationWithPayment,
    result: OperationResult,
    now: Date,
  ): Promise<SettlementResult> {
    const { outcome, transaction } = result;
    if (outcome === OnlineOutcome.SUCCEEDED && transaction) {
      await this.money.receive(operation, transaction);
      await this.operations.update(operation.id, {
        state: ProviderOperationState.SUCCEEDED,
        nextCheckAt: null,
      });
      return SettlementResult.PAID;
    }
    if (outcome === OnlineOutcome.DECLINED || outcome === OnlineOutcome.EXPIRED)
      return this.refuse(
        operation,
        ('decline' in result ? result.decline : transaction?.decline) ??
          refused('no_reason', true),
        now,
      );
    // Nobody is there to answer the bank: the owner pays on a page instead.
    if (outcome === OnlineOutcome.ACTION_REQUIRED)
      return this.refuse(
        operation,
        refused(
          'action_required',
          false,
          OnlineDeclineReason.AUTHENTICATION_FAILED,
        ),
        now,
      );
    return this.wait(operation, transaction, now);
  }

  /** The end is not known: after a day the owner may pay by themselves, we go on asking for a week. */
  private async wait(
    operation: OperationWithPayment,
    known: OnlineTransaction | null,
    now: Date,
  ): Promise<SettlementResult> {
    const age = ageOf(operation, now);
    if (age >= NEVER_BEGAN_MS) return this.giveUp(operation, now);
    // Under the lock: a refusal may have come by another way while the provider was answering.
    await this.underLock(operation, async (_, tx) =>
      this.operations.update(
        operation.id,
        {
          ...(known && { state: ProviderOperationState.OPEN }),
          nextCheckAt: CheckSchedule.next(operation, now),
        },
        tx,
      ),
    );
    return known ? SettlementResult.WAITING : SettlementResult.SILENT;
  }

  private async giveUp(
    operation: OperationWithPayment,
    now: Date,
  ): Promise<SettlementResult> {
    this.logger.error(
      `charge ${operation.id}: ${operation.providerCode} has not told how it ended`,
    );
    const isOver = ageOf(operation, now) >= CHARGE_CHECKS_MS;
    await this.underLock(operation, async (subscription, tx, state) => {
      await this.close(operation, SubscriptionPaymentStatus.EXPIRED, null, tx);
      await this.operations.update(
        operation.id,
        {
          state: ProviderOperationState.EXPIRED,
          nextCheckAt: isOver ? null : new Date(now.getTime() + LAST_CHECK_MS),
        },
        tx,
      );
      // Told about already: by an earlier check or by another one at the same moment.
      if (state !== ProviderOperationState.EXPIRED)
        await this.afterFailure(
          subscription,
          operation,
          { canRetry: false, notices: NOT_KNOWN },
          tx,
          now,
        );
    });
    return SettlementResult.SILENT;
  }

  private async refuse(
    operation: OperationWithPayment,
    { reason, canRetry, code }: OnlineDecline,
    now: Date,
  ): Promise<SettlementResult> {
    await this.underLock(operation, async (subscription, tx, state) => {
      await this.close(operation, SubscriptionPaymentStatus.FAILED, reason, tx);
      await this.operations.update(
        operation.id,
        {
          state: ProviderOperationState.DECLINED,
          declineCode: code,
          nextCheckAt: CheckSchedule.next(operation, now),
        },
        tx,
      );
      // After an end that was not known for a day nothing is charged by itself: the owner may have paid.
      if (state !== ProviderOperationState.EXPIRED)
        await this.afterFailure(
          subscription,
          operation,
          { canRetry, notices: FAILED },
          tx,
          now,
        );
    });
    return SettlementResult.UNPAID;
  }

  /** When to try again. The owners hear about the first failure and about the last one. */
  private async afterFailure(
    subscription: SubscriptionWithPlan,
    { paymentId }: OperationWithPayment,
    { canRetry, notices }: { canRetry: boolean; notices: FailureNotices },
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const attempt = await this.attempts.findByPayment(paymentId, tx);
    if (!attempt) return;
    const { consent, periodEnd, purpose } = attempt;
    const term = await this.terms.of(subscription, purpose, tx, now);
    // Paid for otherwise meanwhile.
    if (!term || !isOf(attempt, term)) return;
    const tries = (
      await this.attempts.findOfPeriod(consent, periodEnd, tx)
    ).filter(({ consentId }) => consentId === consent.id);
    const next = canRetry
      ? RenewalScheduleCalculator.retryAt(
          tries[0].createdAt,
          tries.length,
          subscription.timezone,
        )
      : null;
    const retryAt = next && next < term.graceEndsAt ? next : null;
    await this.attempts.planRetry(attempt.id, retryAt, tx);
    if (consent.disabledAt) return;
    await this.consents.update(
      consent.id,
      {
        nextChargeAt: retryAt,
        problem: retryAt ? null : notices.problem,
      },
      tx,
    );
    if (tries.length === 1 || !retryAt)
      await this.notices.announce(
        subscription,
        {
          kind:
            purpose === SubscriptionPaymentPurpose.PLAN
              ? notices.plan
              : notices.ai,
          anchorAt: periodEnd,
          daysBefore: 0,
        },
        tx,
      );
  }

  /** The payment may be closed already: by us a day ago, then a refusal tells how it ended, or with the business. */
  private async close(
    { paymentId }: OperationWithPayment,
    status:
      | typeof SubscriptionPaymentStatus.FAILED
      | typeof SubscriptionPaymentStatus.EXPIRED,
    reason: OnlineDeclineReason | null,
    tx: Tx,
  ): Promise<void> {
    const payment = await this.payments.findById(paymentId, tx);
    const isLateRefusal =
      payment.status === SubscriptionPaymentStatus.EXPIRED &&
      status === SubscriptionPaymentStatus.FAILED;
    if (payment.status === SubscriptionPaymentStatus.PENDING || isLateRefusal)
      await this.requests.closeUnpaid(
        payment,
        BillingActors.provider(),
        reason,
        tx,
        status,
      );
  }

  /** Several may come with an answer at once: the end is written down once. */
  private async underLock(
    { id, payment }: OperationWithPayment,
    act: (
      subscription: SubscriptionWithPlan,
      tx: Tx,
      state: ProviderOperationState,
    ) => Promise<void>,
  ): Promise<void> {
    await this.subscriptions.withLock(
      payment.brandId,
      async (subscription, tx) => {
        const current = await this.operations.find(id, tx);
        if (
          current &&
          current.state !== ProviderOperationState.SUCCEEDED &&
          current.state !== ProviderOperationState.DECLINED
        )
          await act(subscription, tx, current.state);
      },
    );
  }
}

/** The paid time has not moved since the charge. */
function isOf(
  { periodEnd }: Pick<AttemptWithCard, 'periodEnd'>,
  term: RenewalTerm,
): boolean {
  return term.periodEnd.getTime() === periodEnd.getTime();
}

function ageOf({ createdAt }: OperationWithPayment, now: Date): number {
  return now.getTime() - createdAt.getTime();
}
