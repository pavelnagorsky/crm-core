import { Injectable } from '@nestjs/common';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AccessDatesCalculator } from '../../compute/access-dates.calculator.js';
import { PaymentTermsResolver } from '../../compute/payment-terms.resolver.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { AiPaymentTerms } from '../../interfaces/ai-payment-terms.interface.js';
import { PaymentPreview } from '../../interfaces/payment-preview.interface.js';
import { PaymentPreviewInput } from '../../interfaces/payment-preview-input.type.js';
import { PaymentTerms } from '../../interfaces/payment-terms.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import {
  assertPaidAfterRequest,
  assertPaidByNow,
  assertPlanAgreed,
  assertRequestPlanAgreed,
  notConfirmable,
} from '../../rules/payment-acceptance.rules.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';
import { PaymentConfirmationService } from './payment-confirmation.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

/**
 * The new end of the access before a payment is recorded or confirmed. The dates come from the code the payment itself
 * goes through; what it would refuse is refused here too, except an open request, which the administrator decides about.
 */
@Injectable()
export class PaymentPreviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly periods: SubscriptionPeriodService,
    private readonly aiApplication: AiPaymentApplicationService,
    private readonly confirmation: PaymentConfirmationService,
  ) {}

  /** «Записать оплату». */
  async ofRecorded(
    brandId: string,
    input: PaymentPreviewInput,
    now = new Date(),
  ): Promise<PaymentPreview> {
    assertPaidByNow(input.paidAt, now);
    const subscription = await this.subscriptions.findByBrandOrThrow(brandId);
    if ('kind' in input)
      return this.ofAi(
        subscription,
        await this.aiApplication.termsByHand(subscription, input, this.db, now),
        now,
      );
    const { plan, billingPeriod, paidAt } = input;
    assertPlanAgreed(plan, subscription);
    return this.ofPlan(
      subscription,
      { planId: plan.id, billingPeriod, paidAt },
      now,
    );
  }

  /** «Оплачено» for a request. */
  async ofRequest(
    id: string,
    paidAt: Date,
    now = new Date(),
  ): Promise<PaymentPreview> {
    const payment = await this.payments.findWithPlan(id);
    this.confirmation.assertConfirmable(payment);
    const subscription = await this.subscriptions.findByBrandOrThrow(
      payment.brandId,
    );
    assertPaidAfterRequest(
      paidAt,
      payment.createdAt,
      subscription.timezone,
      now,
    );
    assertRequestPlanAgreed(payment, subscription);
    switch (payment.purpose) {
      case SubscriptionPaymentPurpose.PLAN:
        return this.ofPlan(
          subscription,
          PaymentTermsResolver.ofPlan(payment, paidAt),
          now,
        );
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
        return this.ofAi(
          subscription,
          PaymentTermsResolver.ofAi(payment, paidAt),
          now,
        );
      case SubscriptionPaymentPurpose.OTHER:
        // Changes no dates, so there is nothing to look at before.
        throw notConfirmable(payment);
    }
  }

  private async ofPlan(
    subscription: SubscriptionWithPlan,
    terms: PaymentTerms,
    now: Date,
  ): Promise<PaymentPreview> {
    const { period } = await this.periods.project(
      subscription,
      terms,
      this.db,
      now,
    );
    return previewOf(
      subscription,
      period,
      AccessDatesCalculator.accessEndsAt(
        subscription.trialEndsAt,
        period.periodEnd,
      ),
    );
  }

  private async ofAi(
    subscription: SubscriptionWithPlan,
    terms: AiPaymentTerms,
    now: Date,
  ): Promise<PaymentPreview> {
    const { months } = await this.aiApplication.project(
      subscription,
      terms,
      this.db,
      now,
    );
    const periodEnd = months.at(-1)!.endsAt;
    return previewOf(
      subscription,
      { periodStart: months[0].startsAt, periodEnd },
      periodEnd,
    );
  }
}

function previewOf(
  { timezone }: SubscriptionWithPlan,
  { periodStart, periodEnd }: { periodStart: Date; periodEnd: Date },
  accessUntil: Date,
): PaymentPreview {
  return {
    periodStart,
    periodEnd,
    accessUntil,
    lastAccessDate: SubscriptionStateCalculator.lastDayBefore(
      accessUntil,
      timezone,
    ),
  };
}
