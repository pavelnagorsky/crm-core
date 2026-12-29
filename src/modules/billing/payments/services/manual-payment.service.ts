import { BadRequestException, Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionPayment,
  PaymentSource,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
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
import { OnlinePaymentCheckService } from '../online/services/online-payment-check.service.js';
import { ProviderOperationService } from '../online/services/provider-operation.service.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';
import { PaymentApplicationService } from './payment-application.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

type Tx = Prisma.TransactionClient;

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
    private readonly checks: OnlinePaymentCheckService,
    private readonly operations: ProviderOperationService,
  ) {}

  /** «Записать оплату»: a MANUAL payment created PAID and applied at once. */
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
    await this.checks.beforeChange(brandId, purpose, input.actor);
    const seen = await this.payments.findAllPending({ brandId, purpose });
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const recorded = await this.recorded(brandId, input, tx);
      if (recorded) return recorded;
      assertPlanAgreed(input.plan, subscription);
      await this.assertNoPending(
        brandId,
        purpose,
        seen,
        input.replacePending,
        tx,
      );
      const persist: PaymentToApply['persist'] = (period) =>
        tx.subscriptionPayment.create({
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
        tx,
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
    await this.checks.beforeChange(brandId, purpose, input.actor);
    const seen = await this.payments.findAllPending({ brandId, purpose });
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const recorded = await this.recorded(brandId, input, tx);
      if (recorded) return recorded;
      await this.assertNoPending(
        brandId,
        purpose,
        seen,
        input.replacePending,
        tx,
      );
      const terms = await this.aiApplication.termsByHand(
        subscription,
        input,
        tx,
        now,
      );
      return this.aiApplication.apply(
        subscription,
        {
          terms,
          persist: (period) =>
            tx.subscriptionPayment.create({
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
        tx,
        now,
      );
    });
  }

  /** The same payment sent again: the first answer was lost on the way. */
  private recorded(
    brandId: string,
    { operationId }: RecordedPayment,
    tx: Tx,
  ): Promise<SubscriptionPayment | null> {
    return tx.subscriptionPayment.findUnique({
      where: { id: operationId, brandId },
    });
  }

  /**
   * An open request for the same is a question to the administrator: confirm it or, with `replacePending`, close it by
   * this payment. `seen` was read before the lock: when one of them was paid meanwhile, the same money would come twice.
   */
  private async assertNoPending(
    brandId: string,
    purpose: SubscriptionPaymentPurpose,
    seen: SubscriptionPayment[],
    replacePending: boolean,
    tx: Tx,
  ): Promise<void> {
    await this.operations.assertAllLeftAlone(
      await this.payments.findAllPending({ brandId, purpose }, tx),
      tx,
      new Date(),
    );
    const open = await this.payments.findPendingByBrand(brandId, purpose, tx);
    if (open && !(replacePending && seen.some(({ id }) => id === open.id)))
      throw paymentPending(open);
    const paid = await tx.subscriptionPayment.findFirst({
      where: {
        id: { in: seen.map(({ id }) => id) },
        status: SubscriptionPaymentStatus.PAID,
      },
    });
    if (paid) throw paymentPending(paid);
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

/** The columns of a MANUAL payment that is PAID from the start. */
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
    source: PaymentSource.MANUAL,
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
