import { Injectable, Logger } from '@nestjs/common';
import {
  BillingPeriod,
  BillingPlan,
  SubscriptionNoticeKind,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { BrandService } from '../../../brand/services/brand.service.js';
import { SubscriptionEmailData } from '../../../notifications/interfaces/subscription-email-data.interface.js';
import { SubscriptionAccessEndedNotification } from '../../../notifications/messages/subscription-access-ended.notification.js';
import { SubscriptionAccessLimitedNotification } from '../../../notifications/messages/subscription-access-limited.notification.js';
import { SubscriptionPeriodEndingNotification } from '../../../notifications/messages/subscription-period-ending.notification.js';
import { SubscriptionTrialEndingNotification } from '../../../notifications/messages/subscription-trial-ending.notification.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { SubscriptionNoticeDue } from '../../interfaces/subscription-notice-due.interface.js';
import { SubscriptionNotificationFactory } from '../../interfaces/subscription-notification-factory.type.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { awaitsManager } from '../../rules/awaits-manager.rules.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';
import { CustomPlanMailService } from './custom-plan-mail.service.js';
import { RenewalMailService } from './renewal-mail.service.js';

/** Text variant of a notice when a payment request is already open. */
const PENDING_VARIANT = 'PENDING';
/** Trial-ending variant when the owner has an open request for «Сеть». */
const REQUESTED_VARIANT = 'REQUESTED';
/** Trial-ending variant when no standard plan fits the brand: the manager writes first. */
const DISCUSS_VARIANT = 'DISCUSS';
/** The AI for clients, which has a term of its own. */
const AI_VARIANT = 'AI';
const AI_PENDING_VARIANT = 'AI_PENDING';
/** Auto-renewal is on, but something is in its way: the owner has to pay by themselves. */
const RENEWAL_BROKEN_VARIANT = 'RENEWAL_BROKEN';
const AI_RENEWAL_BROKEN_VARIANT = 'AI_RENEWAL_BROKEN';

/** TRIAL_ENDING, PERIOD_ENDING, ACCESS_ENDED, ACCESS_LIMITED (plan section 9.1). */
@Injectable()
export class SubscriptionNoticeMailService {
  private readonly logger = new Logger(SubscriptionNoticeMailService.name);

  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly brands: BrandService,
    private readonly usage: BillingUsageService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly payments: SubscriptionPaymentService,
    private readonly customPlanMail: CustomPlanMailService,
    private readonly consents: RenewalConsentService,
    private readonly renewalMail: RenewalMailService,
  ) {}

  /**
   * The emails of a due notice to the owners; none when no owner has an email. A trial-ending
   * notice that tells the owners no standard plan fits also asks the platform to write first.
   */
  async build(
    subscription: SubscriptionWithPlan,
    due: SubscriptionNoticeDue,
    now = new Date(),
  ): Promise<BillingEmail[]> {
    const { kind } = due;
    if (RenewalMailService.isAbout(kind))
      return this.renewalMail.notice(subscription, kind, due.anchorAt);
    if (
      kind === SubscriptionNoticeKind.AI_TRIAL_ENDING ||
      kind === SubscriptionNoticeKind.AI_PERIOD_ENDING
    )
      return this.buildAi(subscription, kind, due.anchorAt, now);
    const brandId = subscription.brandId;
    const [recipients, brandName, settings, open] = await Promise.all([
      this.sender.owners(brandId),
      this.brands.findName(brandId),
      this.settings.get(),
      this.payments.findPendingByBrand(
        brandId,
        SubscriptionPaymentPurpose.PLAN,
      ),
    ]);
    if (!recipients.length || !brandName) {
      this.logger.warn(
        `Notice ${due.kind} for brand ${brandId}: no recipients, skipped`,
      );
      return [];
    }
    const pending = awaitsManager(open) ? open : null;
    const actionLink = this.links.billing(brandId);
    const data: SubscriptionEmailData = pending
      ? {
          ...BillingEmailFormat.payment(
            pending,
            brandName,
            subscription.timezone,
            actionLink,
          ),
          variant: PENDING_VARIANT,
        }
      : {
          brandId,
          brandName,
          recipientFirstName: null,
          timezone: subscription.timezone,
          actionLink,
        };
    const lastDay = BillingEmailFormat.lastMoment(subscription.accessEndsAt);
    // Not the threshold: the period may have become shorter since it passed.
    const daysLeft = SubscriptionStateCalculator.calendarDaysBetween(
      now,
      subscription.accessEndsAt,
      subscription.timezone,
    );

    let create: SubscriptionNotificationFactory;
    switch (kind) {
      case SubscriptionNoticeKind.TRIAL_ENDING:
        create = (to, d) => new SubscriptionTrialEndingNotification(to, d);
        data.daysLeft = daysLeft;
        data.lastDay = lastDay;
        if (pending) break;
        if (subscription.customPlanRequestedAt) {
          data.variant = REQUESTED_VARIANT;
          break;
        }
        await this.addSuggestion(subscription, data, now);
        break;
      case SubscriptionNoticeKind.PERIOD_ENDING:
        create = (to, d) => new SubscriptionPeriodEndingNotification(to, d);
        data.daysLeft = daysLeft;
        data.lastDay = lastDay;
        if (pending) break;
        if (
          await this.isRenewalBroken(
            subscription,
            SubscriptionPaymentPurpose.PLAN,
          )
        )
          data.variant = RENEWAL_BROKEN_VARIANT;
        await this.addRenewal(subscription, data, now);
        break;
      case SubscriptionNoticeKind.ACCESS_ENDED:
        create = (to, d) => new SubscriptionAccessEndedNotification(to, d);
        data.lastDay = lastDay;
        if (settings.enforcementEnabled)
          data.graceLastDay = BillingEmailFormat.lastMoment(
            SubscriptionStateCalculator.graceEndsAt(
              subscription,
              settings.graceDays,
            ),
          );
        break;
      case SubscriptionNoticeKind.ACCESS_LIMITED:
        create = (to, d) => new SubscriptionAccessLimitedNotification(to, d);
        break;
    }
    const emails = this.sender.build(recipients, data, create);
    if (data.variant === DISCUSS_VARIANT)
      emails.push(...(await this.customPlanMail.needed(subscription)));
    return emails;
  }

  /** The trial or the paid term of the AI for clients ends: a term and a request of its own. */
  private async buildAi(
    subscription: SubscriptionWithPlan,
    kind:
      | typeof SubscriptionNoticeKind.AI_TRIAL_ENDING
      | typeof SubscriptionNoticeKind.AI_PERIOD_ENDING,
    endsAt: Date,
    now: Date,
  ): Promise<BillingEmail[]> {
    const { brandId, timezone } = subscription;
    const [recipients, brandName, open] = await Promise.all([
      this.sender.owners(brandId),
      this.brands.findName(brandId),
      this.payments.findPendingByBrand(
        brandId,
        SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
      ),
    ]);
    if (!brandName) return [];
    const pending = awaitsManager(open) ? open : null;
    const isBroken =
      kind === SubscriptionNoticeKind.AI_PERIOD_ENDING &&
      (await this.isRenewalBroken(
        subscription,
        SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
      ));
    const usual = isBroken ? AI_RENEWAL_BROKEN_VARIANT : AI_VARIANT;
    const data: SubscriptionEmailData = {
      brandId,
      brandName,
      recipientFirstName: null,
      timezone,
      actionLink: this.links.clientBot(brandId),
      variant: pending ? AI_PENDING_VARIANT : usual,
      paymentNumber: pending && PaymentReference.format(pending.number),
      daysLeft: SubscriptionStateCalculator.calendarDaysBetween(
        now,
        endsAt,
        timezone,
      ),
      lastDay: BillingEmailFormat.lastMoment(endsAt),
    };
    return this.sender.build(recipients, data, (to, d) =>
      kind === SubscriptionNoticeKind.AI_TRIAL_ENDING
        ? new SubscriptionTrialEndingNotification(to, d)
        : new SubscriptionPeriodEndingNotification(to, d),
    );
  }

  private async isRenewalBroken(
    { id }: SubscriptionWithPlan,
    purpose: SubscriptionPaymentPurpose,
  ): Promise<boolean> {
    return !!(await this.consents.findWorking(id, purpose))?.problem;
  }

  /** Trial end: the first standard plan that fits, or a link that leaves a «Сеть» request. */
  private async addSuggestion(
    subscription: SubscriptionWithPlan,
    data: SubscriptionEmailData,
    now: Date,
  ): Promise<void> {
    const usage = await this.usage.usage(subscription.brandId);
    const plan = await this.usage.suggestedPlan(
      subscription.countryCode,
      usage,
      now,
    );
    if (!plan) {
      data.variant = DISCUSS_VARIANT;
      data.actionLink = this.links.customPlanRequest(subscription.brandId);
      return;
    }
    data.planName = plan.name;
    data.suggestedPlan = true;
    await this.addPrice(subscription, plan, BillingPeriod.MONTH, data, now);
  }

  /** Period end: the current plan and what a renewal costs today. */
  private async addRenewal(
    subscription: SubscriptionWithPlan,
    data: SubscriptionEmailData,
    now: Date,
  ): Promise<void> {
    if (!subscription.plan) return;
    data.planName = subscription.plan.name;
    await this.addPrice(
      subscription,
      subscription.plan,
      subscription.billingPeriod ?? BillingPeriod.MONTH,
      data,
      now,
    );
  }

  /** The price for the preferred period, else for the other one. */
  private async addPrice(
    subscription: SubscriptionWithPlan,
    plan: Pick<BillingPlan, 'id' | 'pricingMode'>,
    preferred: BillingPeriod,
    data: SubscriptionEmailData,
    now: Date,
  ): Promise<void> {
    const [plans, settings] = await Promise.all([
      this.plans.findAllCached(),
      this.settings.get(),
    ]);
    const other =
      preferred === BillingPeriod.MONTH
        ? BillingPeriod.YEAR
        : BillingPeriod.MONTH;
    for (const period of [preferred, other]) {
      const price = PricingCountryResolver.subscriptionPrice(
        subscription,
        plan,
        period,
        plans,
        settings.defaultCountryCode,
        now,
      );
      if (!price) continue;
      data.billingPeriod = period;
      data.amount = BillingEmailFormat.money(price.amount, price.currency);
      return;
    }
  }
}
