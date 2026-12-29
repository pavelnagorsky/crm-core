import { Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  ProviderOperationKind,
  ProviderOperationState,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { PaymentCloseReason } from '../../../enums/payment-close-reason.enum.js';
import { PaymentRequestService } from '../../services/payment-request.service.js';
import { CheckSchedule } from '../compute/check-schedule.js';
import {
  FIRST_CHECK_MS,
  LAST_CHECK_MS,
} from '../constants/online-payment-timing.js';
import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { PaymentPageState } from '../enums/payment-page-state.enum.js';
import { SettlementResult } from '../enums/settlement-result.enum.js';
import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
import { OperationAnswer } from '../interfaces/operation-answer.interface.js';
import { OperationWithPayment } from '../interfaces/operation-with-payment.interface.js';
import { PaymentPageSnapshot } from '../interfaces/payment-page-snapshot.interface.js';
import { RefundSettlementService } from '../../refunds/services/refund-settlement.service.js';
import { ChargeSettlementService } from '../../renewals/services/charge-settlement.service.js';
import { OnlineProviders } from './online-providers.service.js';
import {
  isOpening,
  ProviderOperationService,
} from './provider-operation.service.js';
import { ReceivedMoneyService } from './received-money.service.js';

/** The money is somewhere on its way: neither came nor refused. */
const MOVING: OnlineOutcome[] = [
  OnlineOutcome.PENDING,
  OnlineOutcome.ACTION_REQUIRED,
  OnlineOutcome.UNKNOWN,
];

const NO_PAGE: PaymentPageSnapshot = {
  state: PaymentPageState.UNKNOWN,
  transactions: [],
};

/**
 * Brings an operation to what the provider says about it. A notification, a return of the payer and the job all come
 * here, in any order and as many times as they like; none of them is believed, the provider is asked.
 */
@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);

  constructor(
    private readonly providers: OnlineProviders,
    private readonly operations: ProviderOperationService,
    private readonly money: ReceivedMoneyService,
    private readonly requests: PaymentRequestService,
    private readonly refunds: RefundSettlementService,
    private readonly charges: ChargeSettlementService,
  ) {}

  /** `uid`: a transaction the provider has named, it may be missing on the page. */
  async settle(
    operation: OperationWithPayment,
    uid: string | null = null,
    now = new Date(),
  ): Promise<SettlementResult> {
    if (operation.kind === ProviderOperationKind.REFUND)
      return this.refunds.settle(operation, now);
    // Nobody has the address of its page, but money the provider names is money.
    const isCharge = operation.kind === ProviderOperationKind.CHARGE;
    if (!isCharge && !operation.externalRef && !uid)
      return this.dropUnanswered(operation, now);
    const answer = await this.ask(operation, uid);
    if (!answer)
      return isCharge
        ? this.charges.settle(operation, null, now)
        : this.unheard(operation, now);
    for (const transaction of answer.transactions)
      if (transaction.outcome === OnlineOutcome.SUCCEEDED)
        await this.receive(operation, transaction, now);

    const payments = answer.transactions.filter(
      ({ kind }) => kind === OnlineTransactionKind.PAYMENT,
    );
    const isPaid = payments.some(
      ({ outcome }) => outcome === OnlineOutcome.SUCCEEDED,
    );
    if (isPaid)
      await this.operations.update(operation.id, {
        state: ProviderOperationState.SUCCEEDED,
        nextCheckAt: null,
      });
    if (!answer.complete) {
      this.logger.warn(
        `operation ${operation.id}: transaction ${uid} is not shown yet`,
      );
      return SettlementResult.SILENT;
    }
    if (isPaid) return SettlementResult.PAID;
    if (isCharge) return this.charges.settle(operation, payments, now);
    return operation.externalRef
      ? this.withoutMoney(operation, answer.state, payments, now)
      : this.dropUnanswered(operation, now);
  }

  /** A refund we have asked for is shown next to its payment: it is not money that went back past us. */
  private async receive(
    operation: OperationWithPayment,
    money: OnlineTransaction,
    now: Date,
  ): Promise<void> {
    const own =
      money.kind === OnlineTransactionKind.REFUND && money.operationId
        ? await this.operations.find(money.operationId)
        : null;
    if (own?.kind === ProviderOperationKind.REFUND)
      await this.refunds.settle(own, now);
    else await this.money.receive(operation, money);
  }

  /** We go on asking until somebody answers; the business may pay anew as soon as the usual time is over. */
  private async unheard(
    operation: OperationWithPayment,
    now: Date,
  ): Promise<SettlementResult> {
    if (!CheckSchedule.isOver(operation, now)) {
      await this.schedule(operation, {}, now);
      return SettlementResult.SILENT;
    }
    this.logger.error(
      `operation ${operation.id}: ${operation.providerCode} has not told how it ended, asking goes on`,
    );
    await this.requests.closeOnline(
      operation.payment,
      { status: SubscriptionPaymentStatus.EXPIRED },
      now,
    );
    await this.operations.update(operation.id, {
      nextCheckAt: new Date(now.getTime() + LAST_CHECK_MS),
    });
    return SettlementResult.SILENT;
  }

  private async withoutMoney(
    operation: OperationWithPayment,
    page: PaymentPageState,
    payments: OnlineTransaction[],
    now: Date,
  ): Promise<SettlementResult> {
    if (operation.state === ProviderOperationState.SUCCEEDED)
      return SettlementResult.PAID;
    if (operation.state !== ProviderOperationState.OPEN) {
      await this.schedule(operation, {}, now);
      return SettlementResult.UNPAID;
    }
    const moving = payments.find(({ outcome }) => MOVING.includes(outcome));
    const isOver = CheckSchedule.isOver(operation, now);
    if (!isOver && moving) {
      // Counted from the first time: a payer who has left must not hold the payment for a day.
      const { authorizedAt, authorizedUid } = operation;
      await this.schedule(
        operation,
        {
          authorizedAt: authorizedAt ?? now,
          authorizedUid: authorizedUid ?? moving.uid,
        },
        now,
      );
      return SettlementResult.WAITING;
    }
    if (!isOver && page !== PaymentPageState.CLOSED) {
      await this.schedule(operation, {}, now);
      return page === PaymentPageState.OPEN
        ? SettlementResult.WAITING
        : SettlementResult.SILENT;
    }
    if (moving || page !== PaymentPageState.CLOSED)
      this.logger.error(
        `gave up on operation ${operation.id}: ${operation.providerCode} never told how it ended`,
      );
    return this.close(operation, payments, now);
  }

  private async close(
    operation: OperationWithPayment,
    payments: OnlineTransaction[],
    now: Date,
  ): Promise<SettlementResult> {
    const ended = payments.find(({ decline }) => decline);
    const decline = ended?.decline;
    const closed = await this.requests.closeOnline(
      operation.payment,
      {
        status: decline
          ? SubscriptionPaymentStatus.FAILED
          : SubscriptionPaymentStatus.EXPIRED,
        reason: decline?.reason,
        endedUid: ended?.uid,
      },
      now,
    );
    if (!closed) {
      // Also when the usual time is over: the hold ends soon.
      await this.operations.update(operation.id, {
        nextCheckAt: new Date(now.getTime() + FIRST_CHECK_MS),
      });
      return SettlementResult.WAITING;
    }
    await this.schedule(
      operation,
      {
        state: decline
          ? ProviderOperationState.DECLINED
          : ProviderOperationState.EXPIRED,
        declineCode: decline?.code,
      },
      now,
    );
    return SettlementResult.UNPAID;
  }

  /** We asked for a page and have not saved the answer. */
  private async dropUnanswered(
    operation: OperationWithPayment,
    now: Date,
  ): Promise<SettlementResult> {
    if (isOpening(operation, now)) return SettlementResult.WAITING;
    await this.requests.closeOnline(operation.payment, {
      status: SubscriptionPaymentStatus.CANCELED,
      reason: PaymentCloseReason.PageFailed,
    });
    await this.operations.update(operation.id, { nextCheckAt: null });
    return SettlementResult.UNPAID;
  }

  /** Null: no answer. */
  private async ask(
    operation: OperationWithPayment,
    uid: string | null,
  ): Promise<OperationAnswer | null> {
    const { providerCode, providerAccount, externalRef } = operation;
    const provider = this.providers.find(providerCode, providerAccount);
    if (!provider) {
      this.logger.error(
        `operation ${operation.id} is of ${providerCode} ${providerAccount}, which is not set up`,
      );
      return null;
    }
    try {
      const page = externalRef
        ? await provider.fetchPage({
            ref: externalRef,
            expiresAt: operation.expiresAt,
          })
        : NO_PAGE;
      return await this.completed(provider, operation, page, uid);
    } catch (error) {
      this.logger.warn(
        `${providerCode} did not answer about operation ${operation.id}: ${String(error)}`,
      );
      return null;
    }
  }

  /** With what the page does not show: a dispute, or anything when the page is not readable. */
  private async completed(
    provider: OnlinePaymentProvider,
    operation: OperationWithPayment,
    { state, transactions: shown }: PaymentPageSnapshot,
    uid: string | null,
  ): Promise<OperationAnswer> {
    const transactions = [...shown];
    if (state === PaymentPageState.UNKNOWN && !shown.length) {
      const found = await provider.findOperation({
        operationId: operation.id,
        kind: OnlineTransactionKind.PAYMENT,
        paymentUid: null,
      });
      if (found) transactions.push(found);
    }
    if (!uid || transactions.some((known) => known.uid === uid))
      return { state, transactions, complete: true };
    const named = await provider.findTransaction(uid);
    if (!named || !(await this.belongs(named, operation, transactions)))
      return { state, transactions, complete: false };
    return { state, transactions: [...transactions, named], complete: true };
  }

  private async belongs(
    { operationId, parentUid }: OnlineTransaction,
    { id, providerCode, providerAccount }: OperationWithPayment,
    known: OnlineTransaction[],
  ): Promise<boolean> {
    if (operationId === id || known.some(({ uid }) => uid === parentUid))
      return true;
    return (
      !!parentUid &&
      (await this.money.operationOf(
        providerCode,
        providerAccount,
        parentUid,
      )) === id
    );
  }

  private async schedule(
    operation: OperationWithPayment,
    data: Pick<
      Prisma.ProviderOperationUncheckedUpdateInput,
      'state' | 'authorizedAt' | 'authorizedUid' | 'declineCode'
    >,
    now: Date,
  ): Promise<void> {
    await this.operations.update(operation.id, {
      ...data,
      nextCheckAt: CheckSchedule.next(operation, now),
    });
  }
}
