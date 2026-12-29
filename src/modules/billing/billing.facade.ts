import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, SubscriptionPaymentPurpose } from '@prisma/client';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { AiAddonService } from './addons/services/ai-addon.service.js';
import { AiAccessCalculator } from './compute/ai-access.calculator.js';
import { EffectiveLimitsCalculator } from './compute/effective-limits.calculator.js';
import { SubscriptionStateCalculator } from './compute/subscription-state.calculator.js';
import { BrandClosedReason } from './enums/brand-closed-reason.enum.js';
import { SubscriptionState } from './enums/subscription-state.enum.js';
import { UsageResource } from './enums/usage-resource.enum.js';
import { AiAccess } from './interfaces/ai-access.interface.js';
import { AiAddonTerms } from './interfaces/ai-addon-terms.interface.js';
import { BrandPlanSummary } from './interfaces/brand-plan-summary.interface.js';
import { LimitReachedPayload } from './interfaces/limit-reached-payload.interface.js';
import { PaidAiFeature } from './interfaces/paid-ai-feature.type.js';
import { PlanAiFeature } from './interfaces/plan-ai-feature.type.js';
import { SubscriptionOrigin } from './interfaces/subscription-origin.interface.js';
import { BillingSettingsService } from './settings/services/billing-settings.service.js';
import { awaitsManager } from './rules/awaits-manager.rules.js';
import { SubscriptionAccessService } from './subscriptions/services/subscription-access.service.js';
import { RenewalConsentService } from './payments/renewals/services/renewal-consent.service.js';
import { PaymentRequestService } from './payments/services/payment-request.service.js';
import { SubscriptionStartService } from './subscriptions/services/subscription-start.service.js';
import { SubscriptionService } from './subscriptions/services/subscription.service.js';
import { SubscriptionNoticeCalculator } from './compute/subscription-notice.calculator.js';
import { SubscriptionEndingNotice } from './interfaces/subscription-ending-notice.interface.js';

/**
 * What other domains need from billing (plan section 10.1). Brands, staff,
 * locations and bookings depend on this facade only.
 */
@Injectable()
export class BillingFacade {
  constructor(
    private readonly settings: BillingSettingsService,
    private readonly subscriptions: SubscriptionService,
    private readonly starts: SubscriptionStartService,
    private readonly requests: PaymentRequestService,
    private readonly access: SubscriptionAccessService,
    private readonly addons: AiAddonService,
    private readonly renewals: RenewalConsentService,
  ) {}

  /** Null too when the card will be charged by itself. */
  async endingNotice(
    brandId: string,
    now = new Date(),
  ): Promise<SubscriptionEndingNotice | null> {
    const [subscription, settings] = await Promise.all([
      this.subscriptions.findByBrand(brandId),
      this.settings.get(),
    ]);
    if (!subscription) return null;
    const due = SubscriptionNoticeCalculator.due(subscription, settings, now);
    if (!due) return null;
    const renewed = await this.renewals.findExpected(
      [brandId],
      SubscriptionPaymentPurpose.PLAN,
      now,
    );
    return renewed.size ? null : { endsAt: due.anchorAt };
  }

  /** BrandService.create, inside its transaction. */
  startSubscription(
    brandId: string,
    ownerUserId: string,
    origin: SubscriptionOrigin,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.starts.start(brandId, ownerUserId, origin, tx);
  }

  /**
   * Staff activation and location creation. Locks the subscription row first and
   * counts after, so two parallel requests cannot both take the last seat.
   */
  async assertUsageIncreaseAllowed(
    brandId: string,
    resource: UsageResource,
    count: () => Promise<number>,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    const settings = await this.settings.read(tx);
    if (!settings.enforcementEnabled) return;
    const subscription = await this.subscriptions.lock(brandId, tx);
    if (!subscription) return;
    const limits = this.access.limits(
      { subscription, pendingPayment: null },
      settings,
      {
        state: SubscriptionStateCalculator.state(
          subscription,
          settings.graceDays,
          now,
        ),
      },
    );
    const limit =
      resource === UsageResource.STAFF ? limits.staff : limits.locations;
    if (limit === null) return;
    const used = await count();
    if (used + 1 <= limit) return;

    const suggested = (
      await this.access.selfServePlans(subscription.countryCode, now)
    ).find((plan) =>
      EffectiveLimitsCalculator.fitsLimit(
        resource === UsageResource.STAFF ? plan.staffLimit : plan.locationLimit,
        used + 1,
      ),
    );
    const payload: LimitReachedPayload = {
      resource,
      limit,
      used,
      planCode: subscription.plan?.code ?? null,
      suggestedPlanCode: suggested?.code ?? null,
    };
    throw new AppException(
      resource === UsageResource.STAFF
        ? ErrorCode.PLAN_STAFF_LIMIT_REACHED
        : ErrorCode.PLAN_LOCATION_LIMIT_REACHED,
      HttpStatus.CONFLICT,
      payload,
    );
  }

  /**
   * The limit of a resource on the brand plan, or null when there is none (enforcement off,
   * no subscription, unlimited plan). Read-only, takes no lock: for hints, not for the check.
   */
  async usageLimit(
    brandId: string,
    resource: UsageResource,
    now = new Date(),
  ): Promise<number | null> {
    const settings = await this.settings.get();
    if (!settings.enforcementEnabled) return null;
    const subscription = await this.subscriptions.findByBrand(brandId);
    if (!subscription) return null;
    const limits = this.access.limits(
      { subscription, pendingPayment: null },
      settings,
      {
        state: SubscriptionStateCalculator.state(
          subscription,
          settings.graceDays,
          now,
        ),
      },
    );
    return resource === UsageResource.STAFF ? limits.staff : limits.locations;
  }

  /**
   * AI agent tool calls: work of the brand is stopped (EXPIRED or SUSPENDED). Always false while enforcement is off,
   * as on stage.
   */
  async isBrandBlocked(brandId: string, now = new Date()): Promise<boolean> {
    const state = await this.access.state(brandId, now);
    return state.view.isBlocked;
  }

  /**
   * Why the business is closed, as the cabinet's block page tells it (GET /users/me/subscription-states: `isBlocked`,
   * `state`, `awaitsManager`); null: it works. The one source of `closed` for the Telegram bot: the session and the
   * details of a card.
   */
  async closedReason(
    brandId: string,
    now = new Date(),
  ): Promise<BrandClosedReason | null> {
    const { view, snapshot } = await this.access.state(brandId, now);
    if (!view.isBlocked) return null;
    if (view.state === SubscriptionState.SUSPENDED)
      return BrandClosedReason.SUPPORT;
    return awaitsManager(snapshot.pendingPayment)
      ? BrandClosedReason.PAYMENT_PENDING
      : BrandClosedReason.UNPAID;
  }

  /** The card of a person in the support bot. */
  async planSummary(
    brandId: string,
    now = new Date(),
  ): Promise<BrandPlanSummary> {
    const { view, snapshot } = await this.access.state(brandId, now);
    return {
      planName: snapshot.subscription?.plan?.name ?? null,
      state: view.state,
      lastAccessDate: view.lastAccessDate,
    };
  }

  /** What the brand may use of a feature of the AI that comes with its plan, from the cache. */
  async aiAccess(
    brandId: string,
    feature: PlanAiFeature,
    now = new Date(),
  ): Promise<AiAccess> {
    const { view, snapshot } = await this.access.state(brandId, now);
    return AiAccessCalculator.compute(
      feature,
      snapshot.subscription,
      view.isBlocked,
      now,
    );
  }

  /**
   * The trial and the paid months of a feature of the AI paid apart from the plan; null: no subscription. Not cached, so
   * a dialogue counts by the rows its transaction sees.
   */
  addonTerms(
    brandId: string,
    feature: PaidAiFeature,
    tx?: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<AiAddonTerms | null> {
    return this.addons.terms(brandId, feature, tx, now);
  }

  /** The same under the lock of the subscription: a payment confirmed at this moment waits. */
  lockAddonTerms(
    brandId: string,
    feature: PaidAiFeature,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<AiAddonTerms | null> {
    return this.addons.lockTerms(brandId, feature, tx, now);
  }

  /** The last dialogue of the trial is taken; the terms are of `lockAddonTerms` of the same transaction. */
  endAddonTrial(
    terms: AiAddonTerms,
    feature: PaidAiFeature,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<void> {
    return this.addons.endTrial(terms, feature, tx, now);
  }

  /** Booking setup and public booking creation (plan section 6.2). */
  isOnlineBookingOpen(brandId: string): Promise<boolean> {
    return this.access.isOnlineBookingOpen(brandId);
  }

  /** Brand deletion, inside its transaction (plan section 4.7). */
  cancelOpenPayments(
    brandId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    return this.requests.cancelOpenPayments(brandId, tx);
  }
}
