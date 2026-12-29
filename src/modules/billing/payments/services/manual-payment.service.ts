import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentProvider,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { AdminAiPaymentInput } from '../../interfaces/admin-ai-payment-input.interface.js';
import { AdminPaymentInput } from '../../interfaces/admin-payment-input.interface.js';
import { PaymentToApply } from '../../interfaces/payment-to-apply.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import {
  assertPaidByNow,
  assertPlanAgreed,
  paymentPending,
} from '../../rules/payment-acceptance.rules.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';
import { PaymentApplicationService } from './payment-application.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

/** Payments an admin creates already PAID: money that came past the requests. */
@Injectable()
export class ManualPaymentService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly application: PaymentApplicationService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly aiApplication: AiPaymentApplicationService,
    private readonly payments: SubscriptionPaymentService,
    private readonly db: DatabaseService,
  ) {}

  /** «Записать оплату»: an OFFLINE payment created PAID and applied at once. */
  async recordPayment(
    brandId: string,
    input: AdminPaymentInput,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    const amount = paidAmount(input, now);
    const [settings, plans] = await Promise.all([
      this.settings.get(),
      this.plans.findAllCached(),
    ]);
    const purpose = SubscriptionPaymentPurpose.PLAN;
    const seen = await this.payments.findPendingByBrand(brandId, purpose);
    return this.subscriptions.withLock(brandId, async (subscription) => {
      const recorded = await this.recorded(brandId, input);
      if (recorded) return recorded;
      assertPlanAgreed(input.plan, subscription);
      await this.assertNoPending(brandId, purpose, seen, input.replacePending);
      const persist: PaymentToApply['persist'] = (period) =>
        this.db.subscriptionPayment.create({
          data: {
            ...period,
            subscriptionId: subscription.id,
            brandId,
            planId: input.plan.id,
            planName: input.plan.name,
            billingPeriod: input.billingPeriod,
            countryCode: PricingCountryResolver.pricingCountry(
              plans,
              subscription.countryCode,
              settings.defaultCountryCode,
              now,
            ),
            amount,
            ...recordedByHand(input, now),
          },
        });
      return this.application.apply(
        subscription,
        {
          terms: {
            planId: input.plan.id,
            billingPeriod: input.billingPeriod,
            paidAt: input.paidAt,
          },
          persist,
        },
        input.actor,
        now,
      );
    });
  }

  /** «Записать оплату» for the AI: any pack and amount. The plan and its term stay. */
  async recordAiPayment(
    brandId: string,
    input: AdminAiPaymentInput,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    const amount = paidAmount(input, now);
    const purpose = SubscriptionPaymentPurpose.AI_CLIENT_BOOKING;
    const seen = await this.payments.findPendingByBrand(brandId, purpose);
    return this.subscriptions.withLock(brandId, async (subscription) => {
      const recorded = await this.recorded(brandId, input);
      if (recorded) return recorded;
      await this.assertNoPending(brandId, purpose, seen, input.replacePending);
      const terms = await this.aiApplication.termsByHand(
        subscription,
        input,
        now,
      );
      return this.aiApplication.apply(
        subscription,
        {
          terms,
          persist: (period) =>
            this.db.subscriptionPayment.create({
              data: {
                ...period,
                subscriptionId: subscription.id,
                brandId,
                purpose,
                billingPeriod: terms.billingPeriod,
                addonKind: terms.kind,
                addonDialogs: terms.dialogs,
                addonPeriodIds: terms.monthIds,
                countryCode: subscription.countryCode,
                amount,
                ...recordedByHand(input, now),
              },
            }),
        },
        input.actor,
        now,
      );
    });
  }

  /** The same payment sent again: the first answer was lost on the way. */
  private recorded(
    brandId: string,
    { operationId }: RecordedPayment,
  ): Promise<SubscriptionPayment | null> {
    return this.db.subscriptionPayment.findUnique({
      where: { id: operationId, brandId },
    });
  }

  /**
   * An open request for the same is a question to the administrator: confirm it or, with `replacePending`, close it by
   * this payment. `seen` was read before the lock: when the request was paid meanwhile, the same money would come twice.
   */
  private async assertNoPending(
    brandId: string,
    purpose: SubscriptionPaymentPurpose,
    seen: SubscriptionPayment | null,
    replacePending: boolean,
  ): Promise<void> {
    const open = await this.payments.findPendingByBrand(brandId, purpose);
    if (open) {
      if (replacePending && open.id === seen?.id) return;
      throw paymentPending(open);
    }
    if (!seen) return;
    const current = await this.payments.findById(seen.id);
    if (current.status === SubscriptionPaymentStatus.PAID)
      throw paymentPending(current);
  }
}

type RecordedPayment = Omit<AdminPaymentInput, 'plan' | 'billingPeriod'>;

function paidAmount(
  { amount: value, paidAt }: RecordedPayment,
  now: Date,
): Prisma.Decimal {
  const amount = MoneyUtils.quantize(value);
  if (amount.lte(0))
    throw new BadRequestException('amount must be greater than 0');
  assertPaidByNow(paidAt, now);
  return amount;
}

/** The columns of an OFFLINE payment that is PAID from the start. */
function recordedByHand(
  {
    operationId,
    currency,
    method,
    reference,
    adminNote,
    paidAt,
    actor,
  }: RecordedPayment,
  now: Date,
) {
  return {
    id: operationId,
    currency: currency.toUpperCase(),
    provider: SubscriptionPaymentProvider.OFFLINE,
    status: SubscriptionPaymentStatus.PAID,
    method,
    reference,
    adminNote,
    paidAt,
    confirmedAt: now,
    confirmedById: actor.id,
    createdById: actor.id,
    createdByRole: actor.role,
  };
}
