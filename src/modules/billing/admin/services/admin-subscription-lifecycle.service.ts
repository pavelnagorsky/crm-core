import { Injectable, NotFoundException } from '@nestjs/common';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import { PaymentCloseReason } from '../../enums/payment-close-reason.enum.js';
import { BrandService } from '../../../brand/services/brand.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BillingOrigin } from '../../compute/billing-origin.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { ChangeSubscriptionCountryDto } from '../../dto/change-subscription-country.dto.js';
import { ExtendTrialsDto } from '../../dto/extend-trials.dto.js';
import { SetAiLimitDto } from '../../dto/set-ai-limit.dto.js';
import { StartSubscriptionDto } from '../../dto/start-subscription.dto.js';
import { AdminSubscriptionDetails } from '../../interfaces/admin-subscription-details.interface.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { AutoRenewalService } from '../../renewals/services/auto-renewal.service.js';
import { RenewalPurpose } from '../../renewals/interfaces/renewal-purpose.type.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionCustomPlanService } from '../../subscriptions/services/subscription-custom-plan.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { SubscriptionStartService } from '../../subscriptions/services/subscription-start.service.js';
import { SubscriptionTermsService } from '../../subscriptions/services/subscription-terms.service.js';
import { PlanAiFeature } from '../../interfaces/plan-ai-feature.type.js';
import { AdminSubscriptionsQueryService } from './admin-subscriptions-query.service.js';

const PRICED_BY_COUNTRY = [
  SubscriptionPaymentPurpose.PLAN,
  SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
];

/** Admin actions on the subscription itself: pilot start, trial, country, the AI, suspension. */
@Injectable()
export class AdminSubscriptionLifecycleService {
  constructor(
    private readonly starts: SubscriptionStartService,
    private readonly terms: SubscriptionTermsService,
    private readonly customPlans: SubscriptionCustomPlanService,
    private readonly settings: BillingSettingsService,
    private readonly brands: BrandService,
    private readonly locations: LocationService,
    private readonly query: AdminSubscriptionsQueryService,
    private readonly subscriptions: SubscriptionService,
    private readonly requests: PaymentRequestService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly renewals: AutoRenewalService,
  ) {}

  /** «Отключить автопродление» on the request of the client. */
  async disableRenewal(
    brandId: string,
    purpose: RenewalPurpose,
    reason: string,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    await this.renewals.disableByAdmin(brandId, purpose, reason, actorId);
    return this.query.findSubscription(brandId);
  }

  /** A subscription for a brand that has none, e.g. one created by a seed (plan section 4.1). */
  async start(
    brandId: string,
    dto: StartSubscriptionDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminSubscriptionDetails> {
    if (!(await this.brands.findActiveIds([brandId])).has(brandId))
      throw new NotFoundException('Brand not found');
    const [origins, settings] = await Promise.all([
      this.locations.findBillingOrigins([brandId]),
      this.settings.get(),
    ]);
    await this.starts.startPilot(
      brandId,
      origins.get(brandId) ??
        BillingOrigin.fallback(settings.defaultCountryCode),
      dto.trialEndsOn,
      BillingActors.admin(actorId),
      now,
    );
    return this.query.findSubscription(brandId, now);
  }

  extendTrials(dto: ExtendTrialsDto, actorId: string): Promise<number> {
    return this.terms.extendTrials(
      dto.until,
      dto.reason,
      dto.dryRun ?? false,
      BillingActors.admin(actorId),
    );
  }

  /** «Закрыть заявку» on «Сеть». */
  async closeCustomPlan(
    brandId: string,
    reason: string,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    await this.customPlans.close(brandId, reason, BillingActors.admin(actorId));
    return this.query.findSubscription(brandId);
  }

  /** The prices are of another country now: open payments with the old ones are closed. */
  async changeCountry(
    brandId: string,
    dto: ChangeSubscriptionCountryDto,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    const actor = BillingActors.admin(actorId);
    for (const purpose of PRICED_BY_COUNTRY)
      await this.checks.beforeChange(brandId, purpose, actor);
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      if (subscription.countryCode === dto.countryCode) return;
      for (const purpose of PRICED_BY_COUNTRY)
        await this.requests.cancelPending(
          subscription,
          purpose,
          actor,
          PaymentCloseReason.CountryChanged,
          tx,
        );
      await this.terms.changeCountry(
        subscription,
        dto.countryCode,
        dto.reason,
        actor,
        tx,
      );
    });
    return this.query.findSubscription(brandId);
  }

  async setAiLimit(
    brandId: string,
    feature: PlanAiFeature,
    dto: SetAiLimitDto,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    await this.terms.setAiLimit(
      brandId,
      feature,
      dto,
      BillingActors.admin(actorId),
    );
    return this.query.findSubscription(brandId);
  }

  async suspend(
    brandId: string,
    reason: string,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    await this.terms.suspend(brandId, reason, BillingActors.admin(actorId));
    return this.query.findSubscription(brandId);
  }

  async resume(
    brandId: string,
    actorId: string,
  ): Promise<AdminSubscriptionDetails> {
    await this.terms.resume(brandId, BillingActors.admin(actorId));
    return this.query.findSubscription(brandId);
  }
}
