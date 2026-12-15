import { Injectable } from '@nestjs/common';
import { BillingActors } from '../../constants/billing-actors.js';
import { CustomPlanRequestDto } from '../../dto/custom-plan-request.dto.js';
import { BrandSubscriptionDetails } from '../../interfaces/brand-subscription-details.interface.js';
import { SubscriptionCustomPlanService } from '../../subscriptions/services/subscription-custom-plan.service.js';
import { BrandSubscriptionQueryService } from './brand-subscription-query.service.js';

/** Owner request for the «Сеть» plan; a repeat of an open request changes nothing. */
@Injectable()
export class BrandCustomPlanRequestService {
  constructor(
    private readonly customPlans: SubscriptionCustomPlanService,
    private readonly query: BrandSubscriptionQueryService,
  ) {}

  async request(
    brandId: string,
    dto: CustomPlanRequestDto,
    userId: string,
    now = new Date(),
  ): Promise<BrandSubscriptionDetails> {
    await this.customPlans.request(
      brandId,
      dto.comment || null,
      BillingActors.owner(userId),
      now,
    );
    return this.query.details(brandId, now);
  }
}
