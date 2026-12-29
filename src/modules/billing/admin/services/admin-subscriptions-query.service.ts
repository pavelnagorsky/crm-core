import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { AdminSubscriptionsRequestDto } from '../../dto/admin-subscriptions-request.dto.js';
import { AdminSubscriptionDetails } from '../../interfaces/admin-subscription-details.interface.js';
import { AdminSubscriptionItem } from '../../interfaces/admin-subscription-item.interface.js';
import { PageWindow } from '../../interfaces/page-window.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { AutoRenewalService } from '../../renewals/services/auto-renewal.service.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';
import { AdminSubscriptionAssessor } from './admin-subscription-assessor.service.js';
import { AdminSubscriptionFilter } from './admin-subscription-filter.service.js';

const RECENT_PAYMENTS = 20;
const RECENT_EVENTS = 50;

/** The admin subscription list and card (plan section 8.3). */
@Injectable()
export class AdminSubscriptionsQueryService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly payments: SubscriptionPaymentService,
    private readonly events: SubscriptionEventService,
    private readonly plans: BillingPlanService,
    private readonly settings: BillingSettingsService,
    private readonly filter: AdminSubscriptionFilter,
    private readonly assessor: AdminSubscriptionAssessor,
    private readonly assessment: SubscriptionAssessmentService,
    private readonly renewals: AutoRenewalService,
  ) {}

  async search(
    dto: AdminSubscriptionsRequestDto,
    now = new Date(),
  ): Promise<PaginatedResult<AdminSubscriptionItem>> {
    const where = await this.filter.where(dto);
    if (!where) return { items: [], totalItems: 0 };
    const window = { skip: (dto.page - 1) * dto.pageSize, take: dto.pageSize };
    if (!this.hasComputedFilters(dto)) {
      const { items, totalItems } = await this.read(where, dto, now, window);
      return { items: await this.assessor.items(items, now), totalItems };
    }
    // State and limits are computed from dates and usage, so they are filtered in memory.
    const { items } = await this.read(where, dto, now, {});
    const matched = await this.applyComputedFilters(items, dto, now);
    const page = matched.slice(window.skip, window.skip + window.take);
    return {
      items: await this.assessor.items(page, now),
      totalItems: matched.length,
    };
  }

  private read(
    where: Prisma.SubscriptionWhereInput,
    {
      orderBy,
      orderDirection: direction = OrderDirection.DESC,
    }: AdminSubscriptionsRequestDto,
    now: Date,
    window: PageWindow,
  ): Promise<PaginatedResult<SubscriptionWithPlan>> {
    return orderBy
      ? this.subscriptions.search(
          where,
          { [orderBy]: direction },
          direction,
          window,
        )
      : this.subscriptions.searchByUrgency(where, now, window);
  }

  async findSubscription(
    brandId: string,
    now = new Date(),
  ): Promise<AdminSubscriptionDetails> {
    const subscription = await this.subscriptions.findByBrandOrThrow(brandId);
    const [[item], plans, settings, payments, events, renewals, card] =
      await Promise.all([
        this.assessor.items([subscription], now),
        this.plans.findAllCached(),
        this.settings.get(),
        this.payments.findRecentForBrand(brandId, RECENT_PAYMENTS),
        this.events.findRecent(subscription.id, RECENT_EVENTS),
        this.renewals.working(subscription, now),
        this.renewals.card(subscription),
      ]);
    const pricingCountry = PricingCountryResolver.pricingCountry(
      plans,
      subscription.countryCode,
      settings.defaultCountryCode,
      now,
    );
    return {
      ...item,
      pricingCountry,
      currency: PricingCountryResolver.currency(plans, pricingCountry),
      renewals,
      card,
      payments,
      events,
    };
  }

  private hasComputedFilters(dto: AdminSubscriptionsRequestDto): boolean {
    return (
      !!dto.state?.length ||
      dto.overLimit !== undefined ||
      dto.needsCustomPlan !== undefined
    );
  }

  /** The state first (dates only), usage only when a limit filter is set. */
  private async applyComputedFilters(
    items: SubscriptionWithPlan[],
    dto: AdminSubscriptionsRequestDto,
    now: Date,
  ): Promise<SubscriptionWithPlan[]> {
    const settings = await this.settings.get();
    const matched = dto.state?.length
      ? items.filter((s) =>
          dto.state!.includes(
            SubscriptionStateCalculator.state(s, settings.graceDays, now),
          ),
        )
      : items;
    if (dto.overLimit === undefined && dto.needsCustomPlan === undefined)
      return matched;
    const assessed = await this.assessment.assess(matched, settings, now);
    return matched.filter((s) => {
      const a = assessed.get(s.brandId)!;
      return (
        (dto.overLimit === undefined || a.overLimit === dto.overLimit) &&
        (dto.needsCustomPlan === undefined ||
          a.needsCustomPlan === dto.needsCustomPlan)
      );
    });
  }
}
