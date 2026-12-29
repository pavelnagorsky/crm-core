import { Injectable, Logger } from '@nestjs/common';
import {
  PaymentRefund,
  PaymentRefundState,
  Prisma,
  ProviderOperationState,
  ProviderTransactionKind,
  TransactionDecision,
} from '@prisma/client';
import { BillingActors } from '../../../constants/billing-actors.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { CheckSchedule } from '../../online/compute/check-schedule.js';
import {
  FIRST_CHECK_MS,
  LAST_CHECK_MS,
  LAST_REPEAT_MS,
  NEVER_BEGAN_MS,
} from '../../online/constants/online-payment-timing.js';
import { OnlineDeclineReason } from '../../online/enums/online-decline-reason.enum.js';
import { OnlineOutcome } from '../../online/enums/online-outcome.enum.js';
import { OnlineTransactionKind } from '../../online/enums/online-transaction-kind.enum.js';
import { SettlementResult } from '../../online/enums/settlement-result.enum.js';
import { OnlinePaymentProvider } from '../../online/interfaces/online-payment-provider.interface.js';
import { OnlineTransaction } from '../../online/interfaces/online-transaction.interface.js';
import { OperationResult } from '../../online/interfaces/operation-result.type.js';
import { OperationWithPayment } from '../../online/interfaces/operation-with-payment.interface.js';
import { OnlineProviders } from '../../online/services/online-providers.service.js';
import { ProviderOperationService } from '../../online/services/provider-operation.service.js';
import { RefundCompletionService } from './refund-completion.service.js';
import { RefundLedgerService } from './refund-ledger.service.js';

const UNKNOWN: OperationResult = {
  outcome: OnlineOutcome.UNKNOWN,
  transaction: null,
};

const NEVER_BEGAN: OperationResult = {
  outcome: OnlineOutcome.DECLINED,
  transaction: null,
  decline: {
    reason: OnlineDeclineReason.DECLINED,
    canRetry: true,
    code: 'never_began',
  },
};

/**
 * Brings a refund to what the provider says about it. The same operation id is sent again only while the provider
 * remembers it (a day): later we ask and never send, so the money cannot go back twice. A refused refund is asked about
 * for a day more: money the provider shows after all has gone.
 */
@Injectable()
export class RefundSettlementService {
  private readonly logger = new Logger(RefundSettlementService.name);

  constructor(
    private readonly providers: OnlineProviders,
    private readonly operations: ProviderOperationService,
    private readonly subscriptions: SubscriptionService,
    private readonly ledger: RefundLedgerService,
    private readonly completion: RefundCompletionService,
  ) {}

  /** The first try, right after the refund is written down. */
  async send(operationId: string): Promise<void> {
    const operation = await this.operations.find(operationId);
    const refund = await this.ledger.findByOperation(operationId);
    const provider = operation && this.providerOf(operation);
    if (!operation || !refund || !provider) return;
    await this.take(
      operation,
      refund,
      await this.ask(provider, operation, refund, false),
      new Date(),
    );
  }

  async settle(
    operation: OperationWithPayment,
    now: Date,
  ): Promise<SettlementResult> {
    const refund = await this.ledger.findByOperation(operation.id);
    if (!refund || refund.state === PaymentRefundState.SUCCEEDED) {
      await this.operations.update(operation.id, { nextCheckAt: null });
      return SettlementResult.PAID;
    }
    const provider = this.providerOf(operation);
    const result = provider
      ? await this.look(provider, operation, refund, now)
      : UNKNOWN;
    if (
      refund.state === PaymentRefundState.DECLINED &&
      result.outcome !== OnlineOutcome.SUCCEEDED
    ) {
      await this.operations.update(operation.id, {
        nextCheckAt: CheckSchedule.next(operation, now),
      });
      return SettlementResult.UNPAID;
    }
    return this.take(operation, refund, result, now);
  }

  private async look(
    provider: OnlinePaymentProvider,
    operation: OperationWithPayment,
    refund: PaymentRefund,
    now: Date,
  ): Promise<OperationResult> {
    try {
      const found = await provider.findOperation({
        operationId: operation.id,
        kind: OnlineTransactionKind.REFUND,
        paymentUid: await this.paymentUid(refund),
      });
      if (found) return { outcome: found.outcome, transaction: found };
    } catch (error) {
      this.logger.warn(
        `${operation.providerCode} did not answer about refund ${refund.id}: ${String(error)}`,
      );
      return UNKNOWN;
    }
    const age = now.getTime() - operation.createdAt.getTime();
    // Never begun, and the last try is long over: nothing will come of it, an administrator may start anew.
    if (
      operation.state === ProviderOperationState.CREATED &&
      age > NEVER_BEGAN_MS
    )
      return NEVER_BEGAN;
    // The first try may be still on its way; an old one is not repeated.
    if (
      operation.state !== ProviderOperationState.CREATED ||
      age < FIRST_CHECK_MS ||
      age > LAST_REPEAT_MS
    )
      return UNKNOWN;
    return this.ask(provider, operation, refund, true);
  }

  private async ask(
    provider: OnlinePaymentProvider,
    operation: OperationWithPayment,
    refund: PaymentRefund,
    isRepeat: boolean,
  ): Promise<OperationResult> {
    if (!provider.refunds) return UNKNOWN;
    try {
      return await provider.refunds.start({
        operationId: operation.id,
        paymentUid: await this.paymentUid(refund),
        amount: refund.amount,
        currency: refund.currency,
        reason: 'Возврат оплаты Klendo',
        isRepeat,
      });
    } catch (error) {
      this.logger.error(`refund ${refund.id} not sent: ${String(error)}`);
      return UNKNOWN;
    }
  }

  private async take(
    operation: OperationWithPayment,
    refund: PaymentRefund,
    { outcome, transaction, ...rest }: OperationResult,
    now: Date,
  ): Promise<SettlementResult> {
    if (outcome === OnlineOutcome.SUCCEEDED && transaction) {
      await this.succeed(operation, refund, transaction);
      return SettlementResult.PAID;
    }
    if (outcome === OnlineOutcome.DECLINED) {
      const decline =
        transaction?.decline ?? ('decline' in rest ? rest.decline : null);
      await this.decline(operation, refund, decline?.code ?? null, now);
      return SettlementResult.UNPAID;
    }
    if (CheckSchedule.isOver(operation, now))
      this.logger.error(
        `refund ${refund.id}: ${operation.providerCode} has not told how it ended, asking goes on`,
      );
    await this.operations.update(operation.id, {
      // The provider knows it: there is nothing to send again.
      ...(transaction && { state: ProviderOperationState.OPEN }),
      nextCheckAt:
        CheckSchedule.next(operation, now) ??
        new Date(now.getTime() + LAST_CHECK_MS),
    });
    return transaction ? SettlementResult.WAITING : SettlementResult.SILENT;
  }

  private async succeed(
    operation: OperationWithPayment,
    refund: PaymentRefund,
    money: OnlineTransaction,
  ): Promise<void> {
    await this.underLock(operation, refund, async (subscription, row, tx) => {
      if (!money.amount.eq(row.amount) || money.currency !== row.currency)
        this.logger.error(
          `refund ${row.id}: ${operation.providerCode} returned ${money.amount.toFixed(2)} ${money.currency}`,
        );
      const now = new Date();
      const occurredAt = money.paidAt ?? now;
      const key = {
        providerCode: operation.providerCode,
        providerAccount: operation.providerAccount,
        uid: money.uid,
      };
      const written = await tx.providerTransaction.upsert({
        where: { providerCode_providerAccount_uid: key },
        create: {
          ...key,
          kind: ProviderTransactionKind.REFUND,
          operationId: operation.id,
          paymentId: row.paymentId,
          parentUid: money.parentUid ?? (await this.paymentUid(row, tx)),
          amount: money.amount,
          currency: money.currency,
          isTest: money.isTest,
          occurredAt,
          receiptUrl: money.receiptUrl,
          decision: TransactionDecision.RECORDED,
        },
        update: {},
      });
      await this.completion.complete(
        subscription,
        row,
        { finishedAt: now, refundTransactionId: written.id },
        BillingActors.admin(row.createdById),
        tx,
        now,
      );
      await this.operations.update(
        operation.id,
        { state: ProviderOperationState.SUCCEEDED, nextCheckAt: null },
        tx,
      );
    });
  }

  private async decline(
    operation: OperationWithPayment,
    refund: PaymentRefund,
    declineCode: string | null,
    now: Date,
  ): Promise<void> {
    await this.underLock(operation, refund, async (_, row, tx) => {
      if (row.state !== PaymentRefundState.PENDING) return;
      await tx.paymentRefund.update({
        where: { id: row.id },
        data: { state: PaymentRefundState.DECLINED, finishedAt: now },
      });
      await this.operations.update(
        operation.id,
        {
          state: ProviderOperationState.DECLINED,
          declineCode,
          nextCheckAt: CheckSchedule.next(operation, now),
        },
        tx,
      );
    });
  }

  /** The money goes back once: whoever comes second finds it gone. */
  private async underLock(
    { payment }: OperationWithPayment,
    { id }: PaymentRefund,
    act: (
      subscription: Parameters<RefundCompletionService['complete']>[0],
      refund: PaymentRefund,
      tx: Prisma.TransactionClient,
    ) => Promise<void>,
  ): Promise<void> {
    await this.subscriptions.withLock(
      payment.brandId,
      async (subscription, tx) => {
        const refund = await this.ledger.findById(id, tx);
        if (refund.state !== PaymentRefundState.SUCCEEDED)
          await act(subscription, refund, tx);
      },
    );
  }

  private providerOf(
    operation: OperationWithPayment,
  ): OnlinePaymentProvider | null {
    const { providerCode, providerAccount } = operation;
    const provider = this.providers.find(providerCode, providerAccount);
    if (!provider)
      this.logger.error(
        `refund operation ${operation.id} is of ${providerCode} ${providerAccount}, which is not set up`,
      );
    return provider ?? null;
  }

  private paymentUid(
    { transactionId }: PaymentRefund,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    return this.ledger.uidOf(transactionId!, tx);
  }
}
