import { Module } from '@nestjs/common';
import { BrandModule } from '../../brand/brand.module.js';
import { UserModule } from '../../user/user.module.js';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingDocumentsModule } from '../documents/billing-documents.module.js';
import { BillingMailModule } from '../mail/billing-mail.module.js';
import { BillingRenewalsModule } from '../renewals/billing-renewals.module.js';
import { BillingUsageModule } from '../usage/billing-usage.module.js';
import { BrandAutoRenewalController } from './controllers/brand-auto-renewal.controller.js';
import { BrandPaymentDocumentsController } from './controllers/brand-payment-documents.controller.js';
import { BrandSubscriptionController } from './controllers/brand-subscription.controller.js';
import { PublicBillingPlansController } from './controllers/public-billing-plans.controller.js';
import { UserSubscriptionStatesController } from './controllers/user-subscription-states.controller.js';
import { BrandAiPurchaseService } from './services/brand-ai-purchase.service.js';
import { BrandCustomPlanRequestService } from './services/brand-custom-plan-request.service.js';
import { BrandPaymentStartService } from './services/brand-payment-start.service.js';
import { BrandPaymentRequestService } from './services/brand-payment-request.service.js';
import { BrandPlanChangeService } from './services/brand-plan-change.service.js';
import { BrandQuoteContextService } from './services/brand-quote-context.service.js';
import { BrandSubscriptionQueryService } from './services/brand-subscription-query.service.js';
import { UserSubscriptionStatesService } from './services/user-subscription-states.service.js';

/** Public prices and the brand owner side of billing (plan section 8.2). */
@Module({
  imports: [
    BillingCoreModule,
    BillingUsageModule,
    BillingRenewalsModule,
    BillingMailModule,
    BillingDocumentsModule,
    BrandModule,
    UserModule,
  ],
  controllers: [
    PublicBillingPlansController,
    UserSubscriptionStatesController,
    BrandSubscriptionController,
    BrandAutoRenewalController,
    BrandPaymentDocumentsController,
  ],
  providers: [
    BrandQuoteContextService,
    BrandSubscriptionQueryService,
    UserSubscriptionStatesService,
    BrandPaymentStartService,
    BrandPaymentRequestService,
    BrandPlanChangeService,
    BrandCustomPlanRequestService,
    BrandAiPurchaseService,
  ],
  exports: [BrandAiPurchaseService],
})
export class BillingOwnerModule {}
