import { Injectable, Logger } from '@nestjs/common';
import {
  ProviderOperationState,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { PreAuthorizeQuestion } from '../interfaces/pre-authorize-question.interface.js';
import { MoneyAcceptanceService } from './money-acceptance.service.js';
import { ProviderOperationService } from './provider-operation.service.js';

/** Answers «may I take this money?». Under the lock: a payment is either closed or being paid, never both. */
@Injectable()
export class PreAuthorizationService {
  private readonly logger = new Logger(PreAuthorizationService.name);

  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly operations: ProviderOperationService,
    private readonly acceptance: MoneyAcceptanceService,
    private readonly payments: SubscriptionPaymentService,
  ) {}

  /** `shop`: who asks. It answers for its own operations only. */
  async allow(
    { operationId, uid, ...money }: PreAuthorizeQuestion,
    shop: Pick<OnlinePaymentProvider, 'code' | 'account'>,
    now = new Date(),
  ): Promise<boolean> {
    const asked = operationId ? await this.operations.find(operationId) : null;
    if (
      asked?.providerCode !== shop.code ||
      asked.providerAccount !== shop.account
    ) {
      this.logger.warn('asked about money of an unknown operation');
      return false;
    }
    const refusal = await this.subscriptions.withLock(
      asked.payment.brandId,
      async (subscription, tx) => {
        const operation = await this.operations.find(asked.id, tx);
        if (operation?.state !== ProviderOperationState.OPEN) return 'closed';
        if (operation.payment.status !== SubscriptionPaymentStatus.PENDING)
          return operation.payment.status;
        // The page is open twice: the first try may still end with money.
        if (operation.authorizedUid && operation.authorizedUid !== uid)
          return 'another try is going on';
        if (await this.isRivalPaying(operation.payment, tx, now))
          return 'somebody else is paying for the same';
        // Money does not lift a suspension.
        if (subscription.suspendedAt) return 'suspended';
        const reason = await this.acceptance.refusal(
          subscription,
          operation.paymentId,
          operation.isTest,
          money,
          tx,
        );
        if (!reason)
          await this.operations.update(
            asked.id,
            { authorizedAt: now, authorizedUid: uid },
            tx,
          );
        return reason;
      },
    );
    if (refusal)
      this.logger.warn(`money refused: operation ${asked.id}: ${refusal}`);
    return !refusal;
  }

  /** The owner and whoever has the link may stand on two pages for one month. */
  private async isRivalPaying(
    payment: SubscriptionPayment,
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<boolean> {
    for (const { id } of await this.payments.findRivals(payment, tx))
      if (
        id !== payment.id &&
        (await this.operations.isMoneyMoving(id, null, tx, now))
      )
        return true;
    return false;
  }
}
