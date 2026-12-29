import { Injectable, Logger } from '@nestjs/common';
import {
  ProviderOperationState,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { SubscriptionService } from '../../../subscriptions/services/subscription.service.js';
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
  ) {}

  async allow(
    { operationId, ...money }: PreAuthorizeQuestion,
    now = new Date(),
  ): Promise<boolean> {
    const asked = operationId ? await this.operations.find(operationId) : null;
    if (!asked) {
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
          await this.operations.update(asked.id, { authorizedAt: now }, tx);
        return reason;
      },
    );
    if (refusal)
      this.logger.warn(`money refused: operation ${asked.id}: ${refusal}`);
    return !refusal;
  }
}
