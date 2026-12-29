import { Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  ProviderOperationState,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { PaymentRequestService } from '../../services/payment-request.service.js';
import { CheckSchedule } from '../compute/check-schedule.js';
import { OnlineOutcome } from '../enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../enums/online-transaction-kind.enum.js';
import { PaymentPageState } from '../enums/payment-page-state.enum.js';
import { SettlementResult } from '../enums/settlement-result.enum.js';
import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { OnlineTransaction } from '../interfaces/online-transaction.interface.js';
import { OperationWithPayment } from '../interfaces/operation-with-payment.interface.js';
import { PaymentPageSnapshot } from '../interfaces/payment-page-snapshot.interface.js';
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

const NO_ANSWER: PaymentPageSnapshot = {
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
  ) {}

  /** `uid`: a transaction the provider has named, it may be missing on the page. */
  async settle(
    operation: OperationWithPayment,
    uid: string | null = null,
    now = new Date(),
  ): Promise<SettlementResult> {
    if (operation.state === ProviderOperationState.CREATED)
      return this.dropUnanswered(operation, now);
    if (operation.state === ProviderOperationState.NOT_STARTED)
      return SettlementResult.UNPAID;

    const answer = await this.ask(operation, uid);
    if (!answer && (uid || !CheckSchedule.isOver(operation, now))) {
      await this.schedule(operation, {}, now);
      return SettlementResult.SILENT;
    }
    const snapshot = answer ?? NO_ANSWER;
    for (const transaction of snapshot.transactions)
      if (transaction.outcome === OnlineOutcome.SUCCEEDED)
        await this.money.receive(operation, transaction, now);

    const payments = snapshot.transactions.filter(
      ({ kind }) => kind === OnlineTransactionKind.PAYMENT,
    );
    if (payments.some(({ outcome }) => outcome === OnlineOutcome.SUCCEEDED)) {
      await this.operations.update(operation.id, {
        state: ProviderOperationState.SUCCEEDED,
        nextCheckAt: null,
      });
      return SettlementResult.PAID;
    }
    return this.withoutMoney(operation, snapshot.state, payments, now);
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
    const isMoving = payments.some(({ outcome }) => MOVING.includes(outcome));
    const isOver = CheckSchedule.isOver(operation, now);
    if (!isOver && isMoving) {
      await this.schedule(operation, { authorizedAt: now }, now);
      return SettlementResult.WAITING;
    }
    if (!isOver && page !== PaymentPageState.CLOSED) {
      await this.schedule(operation, {}, now);
      return page === PaymentPageState.OPEN
        ? SettlementResult.WAITING
        : SettlementResult.SILENT;
    }
    if (isMoving || page !== PaymentPageState.CLOSED)
      this.logger.error(
        `gave up on operation ${operation.id}: ${operation.providerCode} never told how it ended`,
      );
    await this.close(operation, payments, now);
    return SettlementResult.UNPAID;
  }

  private async close(
    operation: OperationWithPayment,
    payments: OnlineTransaction[],
    now: Date,
  ): Promise<void> {
    const decline = payments.find(({ decline }) => decline)?.decline;
    await this.requests.closeOnline(
      operation.payment,
      decline
        ? SubscriptionPaymentStatus.FAILED
        : SubscriptionPaymentStatus.EXPIRED,
      decline?.reason ?? null,
    );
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
  }

  /** We asked for a page and have not saved the answer. */
  private async dropUnanswered(
    operation: OperationWithPayment,
    now: Date,
  ): Promise<SettlementResult> {
    if (isOpening(operation, now)) return SettlementResult.WAITING;
    await this.requests.closeOnline(
      operation.payment,
      SubscriptionPaymentStatus.CANCELED,
      'page_failed',
    );
    return SettlementResult.UNPAID;
  }

  /** Null: no answer. */
  private async ask(
    operation: OperationWithPayment,
    uid: string | null,
  ): Promise<PaymentPageSnapshot | null> {
    const { providerCode, providerAccount } = operation;
    const provider = this.providers.find(providerCode, providerAccount);
    if (!provider) {
      this.logger.error(
        `operation ${operation.id} is of ${providerCode} ${providerAccount}, which is not set up`,
      );
      return null;
    }
    try {
      const page = await provider.fetchPage({
        ref: operation.externalRef!,
        expiresAt: operation.expiresAt,
      });
      const named = await this.missing(provider, operation, page, uid);
      return {
        state: page.state,
        transactions: [...page.transactions, ...named],
      };
    } catch (error) {
      this.logger.warn(
        `${providerCode} did not answer about operation ${operation.id}: ${String(error)}`,
      );
      return null;
    }
  }

  /** Transactions of the operation the page does not show: a dispute, or anything when the page is not readable. */
  private async missing(
    provider: OnlinePaymentProvider,
    operation: OperationWithPayment,
    { state, transactions }: PaymentPageSnapshot,
    uid: string | null,
  ): Promise<OnlineTransaction[]> {
    if (uid && transactions.every((shown) => shown.uid !== uid)) {
      const named = await provider.findTransaction(uid);
      if (named && (await this.belongs(named, operation))) return [named];
    }
    if (state !== PaymentPageState.UNKNOWN || transactions.length) return [];
    const found = await provider.findOperation({
      operationId: operation.id,
      kind: OnlineTransactionKind.PAYMENT,
      paymentUid: null,
    });
    return found ? [found] : [];
  }

  private async belongs(
    { operationId, parentUid }: OnlineTransaction,
    { id, providerCode, providerAccount }: OperationWithPayment,
  ): Promise<boolean> {
    if (operationId === id) return true;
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
      'state' | 'authorizedAt' | 'declineCode'
    >,
    now: Date,
  ): Promise<void> {
    await this.operations.update(operation.id, {
      ...data,
      nextCheckAt: CheckSchedule.next(operation, now),
    });
  }
}
