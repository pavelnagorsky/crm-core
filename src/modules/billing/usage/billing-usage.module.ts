import { Module } from '@nestjs/common';
import { LocationModule } from '../../location/location.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingUsageService } from './services/billing-usage.service.js';
import { PurchaseOfferService } from './services/purchase-offer.service.js';
import { SubscriptionAssessmentService } from './services/subscription-assessment.service.js';

@Module({
  imports: [BillingCoreModule, StaffModule, LocationModule],
  providers: [
    BillingUsageService,
    SubscriptionAssessmentService,
    PurchaseOfferService,
  ],
  exports: [
    BillingUsageService,
    SubscriptionAssessmentService,
    PurchaseOfferService,
  ],
})
export class BillingUsageModule {}
