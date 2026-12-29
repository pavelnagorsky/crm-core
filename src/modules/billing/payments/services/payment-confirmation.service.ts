import { Injectable } from '@nestjs/common';
import {
  PaymentSource,
  SubscriptionPayment,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ConfirmPaymentInput } from '../../interfaces/confirm-payment-input.interface.js';
import {
  assertPaidAfterRequest,
  assertRequestPlanAgreed,
  CONFIRMABLE_STATUSES,
  notConfirmable,
} from '../../rules/payment-acceptance.rules.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { OnlinePaymentCheckService } from '../online/services/online-payment-check.service.js';
import { ProviderOperationService } from '../online/services/provider-operation.service.js';
import { PaymentCompletionService } from './payment-completion.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

/** «Оплачено»: the money of a request has come past the providers. Repeating it is safe. */
@Injectable()
export class PaymentConfirmationService {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly completion: PaymentCompletionService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly operations: ProviderOperationService,
  ) {}

  async confirm(
    id: string,
    { actor, ...money }: ConfirmPaymentInput,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    const payment = await this.payments.findById(id);
    this.assertConfirmable(payment);
    const { timezone } = await this.subscriptions.findByBrandOrThrow(
      payment.brandId,
    );
    assertPaidAfterRequest(money.paidAt, payment.createdAt, timezone, now);
    // The request may have been replaced by an online payment since then.
    const { brandId, purpose } = payment;
    await this.checks.beforeChange(brandId, purpose, actor);

    return this.subscriptions.withLock(brandId, async (locked, tx) => {
      // Read again under the lock: a concurrent confirmation may have applied it already.
      const current = await this.payments.findWithPlan(id, tx);
      if (!CONFIRMABLE_STATUSES.includes(current.status)) return current;
      // Closed while waiting for the lock, most likely by the same money recorded by hand.
      if (
        current.status === SubscriptionPaymentStatus.CANCELED &&
        payment.status !== SubscriptionPaymentStatus.CANCELED
      )
        throw notConfirmable(current);
      assertRequestPlanAgreed(current, locked);
      const open = await this.payments.findPendingByBrand(brandId, purpose, tx);
      if (open) await this.operations.assertLeftAlone(open.id, tx, now);
      return this.completion.complete(locked, current, money, actor, tx, now);
    });
  }

  /** Its status and source let an administrator say «Оплачено». */
  assertConfirmable(payment: SubscriptionPayment): void {
    if (
      !CONFIRMABLE_STATUSES.includes(payment.status) ||
      payment.source !== PaymentSource.MANUAL
    )
      throw notConfirmable(payment);
  }
}
