import { Injectable, Logger } from '@nestjs/common';
import {
  BillingActorRole,
  SubscriptionEventType,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { EventPayload } from '../../compute/event-payload.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PaymentTermsResolver } from '../../compute/payment-terms.resolver.js';
import { ConfirmPaymentInput } from '../../interfaces/confirm-payment-input.interface.js';
import { ConfirmPaymentResult } from '../../interfaces/confirm-payment-result.interface.js';
import { PaymentToApply } from '../../interfaces/payment-to-apply.interface.js';
import {
  assertPaidAfterRequest,
  assertRequestPlanAgreed,
  CONFIRMABLE_STATUSES,
  notConfirmable,
} from '../../rules/payment-acceptance.rules.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { PaymentProviderRegistry } from '../payment-provider.registry.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';
import { PaymentApplicationService } from './payment-application.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

/**
 * The single entry point that turns a payment into PAID and applies it: the admin
 * button now, a webhook later (plan section 10.2). Repeating it is safe.
 */
@Injectable()
export class PaymentConfirmationService {
  private readonly logger = new Logger(PaymentConfirmationService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly events: SubscriptionEventService,
    private readonly application: PaymentApplicationService,
    private readonly providers: PaymentProviderRegistry,
    private readonly aiApplication: AiPaymentApplicationService,
  ) {}

  async confirm(
    id: string,
    input: ConfirmPaymentInput,
    now = new Date(),
  ): Promise<ConfirmPaymentResult> {
    const payment = await this.payments.findById(id);
    const byAdmin = input.actor.role === BillingActorRole.ADMIN;
    if (byAdmin) this.assertAdminConfirmable(payment);
    else if (payment.status === SubscriptionPaymentStatus.PAID)
      return { payment, applied: false };

    const subscription = await this.subscriptions.findByBrandOrThrow(
      payment.brandId,
    );
    assertPaidAfterRequest(
      input.paidAt,
      payment.createdAt,
      subscription.timezone,
      now,
    );
    const amount = MoneyUtils.quantize(input.amount);
    if (
      !amount.eq(payment.amount) ||
      input.currency.toUpperCase() !== payment.currency
    ) {
      await this.recordMismatch(payment, input, amount);
      return { payment, applied: false };
    }

    return this.subscriptions.withLock(payment.brandId, async (locked) => {
      // Read again under the lock: a concurrent confirmation may have applied it already.
      const current = await this.payments.findWithPlan(id);
      if (!CONFIRMABLE_STATUSES.includes(current.status))
        return { payment: current, applied: false };
      if (byAdmin) {
        // Closed while waiting for the lock, most likely by the same money recorded by hand.
        if (
          current.status === SubscriptionPaymentStatus.CANCELED &&
          payment.status !== SubscriptionPaymentStatus.CANCELED
        )
          throw notConfirmable(current);
        assertRequestPlanAgreed(current, locked);
      }
      const persist: PaymentToApply['persist'] = (period) =>
        this.db.subscriptionPayment.update({
          where: { id, status: { in: CONFIRMABLE_STATUSES } },
          data: {
            ...period,
            status: SubscriptionPaymentStatus.PAID,
            paidAt: input.paidAt,
            confirmedAt: now,
            method: input.method,
            externalId: input.externalId ?? undefined,
            reference: input.reference ?? undefined,
            adminNote: input.adminNote ?? undefined,
            providerData: input.providerData,
            confirmedById: input.actor.id,
            failureReason: null,
          },
        });
      const applied =
        current.purpose === SubscriptionPaymentPurpose.PLAN
          ? await this.application.apply(
              locked,
              {
                terms: PaymentTermsResolver.ofPlan(current, input.paidAt),
                persist,
              },
              input.actor,
              now,
            )
          : await this.aiApplication.apply(
              locked,
              {
                terms: PaymentTermsResolver.ofAi(current, input.paidAt),
                persist,
              },
              input.actor,
              now,
            );
      return { payment: applied, applied: true };
    });
  }

  /** Its status and provider let an administrator say «Оплачено». */
  assertAdminConfirmable(payment: SubscriptionPayment): void {
    if (
      !CONFIRMABLE_STATUSES.includes(payment.status) ||
      !this.providers.find(payment.provider)?.capabilities.adminConfirmable
    )
      throw notConfirmable(payment);
  }

  /** The provider reported another amount: nothing is applied, support sorts it out. */
  private async recordMismatch(
    payment: SubscriptionPayment,
    input: ConfirmPaymentInput,
    amount: SubscriptionPayment['amount'],
  ): Promise<void> {
    this.logger.error(
      `Payment ${PaymentReference.format(payment.number)} (${payment.id}) mismatch: expected ${MoneyUtils.format(payment.amount)} ${payment.currency}, got ${MoneyUtils.format(amount)} ${input.currency}`,
    );
    await this.db.$transaction(() =>
      this.events.record(
        { id: payment.subscriptionId, brandId: payment.brandId },
        SubscriptionEventType.PAYMENT_MISMATCH,
        input.actor,
        {
          ...EventPayload.payment(payment),
          receivedAmount: amount,
          receivedCurrency: input.currency.toUpperCase(),
          externalId: input.externalId,
        },
      ),
    );
  }
}
