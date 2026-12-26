import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  AiFeature,
  BillingPeriod,
  BillingPlanPricingMode,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  SubscriptionPaymentProvider,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackQuoteCalculator } from '../../compute/ai-pack-quote.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { PAYMENT_DATE_FUTURE_TOLERANCE_MS } from '../../constants/payment-date-tolerance.js';
import { AdminAiPaymentInput } from '../../interfaces/admin-ai-payment-input.interface.js';
import { AdminPaymentInput } from '../../interfaces/admin-payment-input.interface.js';
import { ComplimentaryExtensionInput } from '../../interfaces/complimentary-extension-input.interface.js';
import { PaymentToApply } from '../../interfaces/payment-to-apply.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';
import { PaymentApplicationService } from './payment-application.service.js';

/** Payments an admin creates already PAID: an offline payment or a free extension. */
@Injectable()
export class ManualPaymentService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly application: PaymentApplicationService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly addons: AiAddonService,
    private readonly aiApplication: AiPaymentApplicationService,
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
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      // The price and the limits of «Сеть» are agreed first, by assigning the plan.
      if (
        input.plan.pricingMode === BillingPlanPricingMode.CUSTOM &&
        input.plan.id !== subscription.planId
      )
        throw new AppException(
          ErrorCode.BILLING_PLAN_NOT_AVAILABLE,
          HttpStatus.CONFLICT,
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
    const { kind, dialogs } = input;
    const isUpgrade = kind === AiAddonPaymentKind.UPGRADE;
    const billingPeriod = isUpgrade ? null : input.billingPeriod;
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const terms = await this.addons.termsOf(
        subscription,
        AiFeature.CLIENT_BOOKING,
        tx,
        now,
      );
      const monthIds = isUpgrade
        ? AiPackQuoteCalculator.upgradable(terms, dialogs, now).map(
            ({ id }) => id,
          )
        : [];
      return this.aiApplication.apply(
        subscription,
        {
          terms: {
            kind,
            dialogs,
            billingPeriod,
            monthIds,
            paidAt: input.paidAt,
          },
          persist: (period) =>
            tx.subscriptionPayment.create({
              data: {
                ...period,
                subscriptionId: subscription.id,
                brandId,
                purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
                billingPeriod,
                addonKind: kind,
                addonDialogs: dialogs,
                addonPeriodIds: monthIds,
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

  /** «Продлить без оплаты»: COMPLIMENTARY, amount 0, event PERIOD_EXTENDED. */
  async extendComplimentary(
    brandId: string,
    input: ComplimentaryExtensionInput,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    if ((input.days === undefined) === (input.until === undefined))
      throw new BadRequestException('Pass exactly one of days and until');
    const [settings, plans] = await Promise.all([
      this.settings.get(),
      this.plans.findAllCached(),
    ]);
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      if (!subscription.plan)
        throw new AppException(
          ErrorCode.SUBSCRIPTION_PLAN_REQUIRED,
          HttpStatus.CONFLICT,
        );
      const pricingCountry = PricingCountryResolver.pricingCountry(
        plans,
        subscription.countryCode,
        settings.defaultCountryCode,
        now,
      );
      const plan = subscription.plan;
      const billingPeriod = subscription.billingPeriod ?? BillingPeriod.MONTH;
      const persist: PaymentToApply['persist'] = (period) =>
        tx.subscriptionPayment.create({
          data: {
            ...period,
            subscriptionId: subscription.id,
            brandId,
            planId: plan.id,
            planName: plan.name,
            billingPeriod,
            countryCode: pricingCountry,
            currency:
              subscription.customCurrency ??
              PricingCountryResolver.currency(plans, pricingCountry),
            amount: MoneyUtils.decimal(0),
            provider: SubscriptionPaymentProvider.COMPLIMENTARY,
            status: SubscriptionPaymentStatus.PAID,
            method: SubscriptionPaymentMethod.NONE,
            adminNote: input.reason,
            paidAt: now,
            confirmedAt: now,
            confirmedById: input.actor.id,
            createdById: input.actor.id,
            createdByRole: input.actor.role,
          },
        });
      const length =
        input.days !== undefined
          ? { days: input.days }
          : {
              until: TimeUtils.zonedDateStart(
                input.until!,
                subscription.timezone,
              ),
            };
      return this.application.apply(
        subscription,
        { terms: { planId: plan.id, billingPeriod, paidAt: now }, persist },
        input.actor,
        tx,
        now,
        length,
      );
    });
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
  if (paidAt.getTime() > now.getTime() + PAYMENT_DATE_FUTURE_TOLERANCE_MS)
    throw new AppException(
      ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  return amount;
}

/** The columns of an OFFLINE payment that is PAID from the start. */
function recordedByHand(
  { currency, method, reference, adminNote, paidAt, actor }: RecordedPayment,
  now: Date,
) {
  return {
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
